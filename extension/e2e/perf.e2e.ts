import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CDPSession, Page } from '@playwright/test';
import { expect, setSettings, test } from './fixtures';

// Spec section 18: while the user scrolls, no long task (50 ms or more) from NeuralFeed, and at
// most 2 ms of content-script time per scroll or mutation burst.
const LONG_TASK_MS = 50;
const BURST_BUDGET_MS = 2;
const SCROLL_FOR_MS = 10_000;

const ADAPTERS = resolve(import.meta.dirname, '../src/adapters');
/** The last run's numbers, for CI logs and docs/performance.md; not committed. */
const RESULTS = resolve(import.meta.dirname, '../../perf/results/trace.json');
const FEEDS: readonly [url: string, fixture: string][] = [
  ['https://www.youtube.com/', 'youtube/fixtures/home.html'],
  ['https://www.tiktok.com/foryou', 'tiktok/fixtures/foryou.html'],
  ['https://www.instagram.com/', 'instagram/fixtures/home.html'],
  ['https://www.linkedin.com/feed/', 'linkedin/fixtures/foryou.html'],
  ['https://x.com/home', 'x/fixtures/home.html'],
  ['https://www.reddit.com/', 'reddit/fixtures/home.html'],
];

/** Loads the next screen of a feed when the reader nears the end, as infinite feeds do. */
const INFINITE_FEED = `<script>
  const page = document.body.innerHTML;
  addEventListener('scroll', () => {
    if (scrollY + innerHeight > document.body.scrollHeight - 2000)
      document.body.insertAdjacentHTML('beforeend', page);
  }, { passive: true });
</script>`;

/** A fixture's items repeated into a tall feed page that keeps growing. */
function feedPage(fixture: string): string {
  const items = readFileSync(resolve(ADAPTERS, fixture), 'utf8');
  return `<!doctype html><html><body>${items.repeat(40)}${INFINITE_FEED}</body></html>`;
}

/** A long article of about 10,000 elements: the worst page the reading measure still takes. */
function longPage(): string {
  const paragraph = (i: number) =>
    `<p>Paragraph ${i} of a long essay, with <a href="#n${i}">a link</a>, <em>some emphasis</em> and <span>a note</span> about attention and reading on screens.</p>`;
  const sections = Array.from(
    { length: 500 },
    (_, s) =>
      `<section><h2>Part ${s}</h2>${Array.from({ length: 4 }, (_, i) => paragraph(s * 4 + i)).join('')}</section>`,
  );
  return `<!doctype html><html><head><meta property="og:type" content="article"><title>Essay</title></head><body><article>${sections.join('')}</article></body></html>`;
}

interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: { data?: { url?: string } };
}

async function startTrace(cdp: CDPSession): Promise<void> {
  await cdp.send('Tracing.start', {
    transferMode: 'ReturnAsStream',
    traceConfig: {
      includedCategories: [
        'devtools.timeline',
        'disabled-by-default-devtools.timeline',
        'toplevel',
      ],
    },
  });
}

async function stopTrace(cdp: CDPSession): Promise<TraceEvent[]> {
  const complete = new Promise<string>((done) => {
    cdp.once('Tracing.tracingComplete', ({ stream }) => {
      if (stream === undefined) throw new Error('Tracing returned no stream.');
      done(stream);
    });
  });
  await cdp.send('Tracing.end');
  const handle = await complete;
  let json = '';
  for (;;) {
    const chunk = await cdp.send('IO.read', { handle });
    json +=
      chunk.base64Encoded === true ? Buffer.from(chunk.data, 'base64').toString() : chunk.data;
    if (chunk.eof) break;
  }
  await cdp.send('IO.close', { handle });
  return (JSON.parse(json) as { traceEvents: TraceEvent[] }).traceEvents;
}

const TASKS = new Set(['RunTask', 'ThreadControllerImpl::RunTask']);
const end = (event: TraceEvent) => event.ts + (event.dur ?? 0);
const within = (inner: TraceEvent, outer: TraceEvent) =>
  inner.pid === outer.pid &&
  inner.tid === outer.tid &&
  inner.ts >= outer.ts &&
  end(inner) <= end(outer);

interface Burst {
  ms: number;
  idle: boolean;
  startup: boolean;
}

/**
 * The content script's time in each task of the page: its function calls and script
 * evaluations (outermost only), summed per enclosing task. Idle callbacks and the script's
 * first evaluation are marked, since only the long-task budget applies to them.
 */
function contentScriptBursts(events: readonly TraceEvent[], scriptPrefix: string): Burst[] {
  const ours = events
    .filter(
      (event) =>
        event.ph === 'X' &&
        (event.name === 'FunctionCall' || event.name === 'EvaluateScript') &&
        event.args?.data?.url?.startsWith(scriptPrefix) === true,
    )
    .sort((a, b) => a.ts - b.ts);
  const outermost = ours.filter((event, i) => !ours.slice(0, i).some((o) => within(event, o)));
  const tasks = events.filter((event) => event.ph === 'X' && TASKS.has(event.name));
  const idle = events.filter((event) => event.ph === 'X' && event.name === 'FireIdleCallback');
  const bursts = new Map<TraceEvent, Burst>();
  for (const event of outermost) {
    const task = tasks.find((t) => within(event, t)) ?? event;
    const burst = bursts.get(task) ?? { ms: 0, idle: false, startup: false };
    burst.ms += (event.dur ?? 0) / 1_000;
    burst.idle ||= idle.some((callback) => within(event, callback));
    burst.startup ||= event.name === 'EvaluateScript';
    bursts.set(task, burst);
  }
  return [...bursts.values()];
}

/** Scrolls with the wheel, as a reader would, for SCROLL_FOR_MS. */
async function scroll(page: Page): Promise<void> {
  await page.mouse.move(400, 300);
  const until = Date.now() + SCROLL_FOR_MS;
  while (Date.now() < until) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(50);
  }
}

async function traceScrolling(page: Page, url: string, html: string, scriptPrefix: string) {
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  const cdp = await page.context().newCDPSession(page);
  await startTrace(cdp);
  await page.goto(url);
  await page.bringToFront();
  await scroll(page);
  const bursts = contentScriptBursts(await stopTrace(cdp), scriptPrefix);
  await cdp.detach();
  return bursts;
}

test.describe('content-script performance @perf', () => {
  test.setTimeout(240_000);

  test('stays within budget while scrolling feeds and a 10k-element page', async ({
    context,
    worker,
  }) => {
    // The e2e build is granted every https site; the Whole browser scope tracks them all. The
    // settings are changed once the background has recorded its time zone in them at startup.
    const stored = () =>
      worker.evaluate(async () => {
        const { trackingSettings } = await chrome.storage.local.get('trackingSettings');
        return trackingSettings as Record<string, unknown> | undefined;
      });
    await expect.poll(async () => (await stored())?.timeZone).toBeDefined();
    await setSettings(worker, { trackingSettings: { ...(await stored()), scope: 'browser' } });
    await expect
      .poll(() =>
        worker.evaluate(async () => {
          const [script] = await chrome.scripting.getRegisteredContentScripts();
          return script?.matches ?? [];
        }),
      )
      .toContain('https://*/*');
    // Node gives chrome-extension: URLs no origin, so resolve against the worker's URL instead.
    const scriptPrefix = new URL('content-scripts/', worker.url()).href;
    const page = await context.newPage();

    const pages: [string, string][] = [
      ...FEEDS.map(([url, fixture]): [string, string] => [url, feedPage(fixture)]),
      ['https://essays.example.com/long-read', longPage()],
    ];
    const measured: Record<string, { longestMs: number; worstBurstMs: number }> = {};
    for (const [url, html] of pages) {
      const bursts = await traceScrolling(page, url, html, scriptPrefix);
      // Proof the tracker ran at all: its 250 ms tick alone gives dozens of tasks.
      expect(bursts.length, `content-script tasks on ${url}`).toBeGreaterThan(20);
      const longest = Math.max(...bursts.map((burst) => burst.ms));
      expect(longest, `longest content-script task on ${url}`).toBeLessThan(LONG_TASK_MS);
      const scrolling = bursts.filter((burst) => !burst.idle && !burst.startup);
      const worst = Math.max(...scrolling.map((burst) => burst.ms));
      measured[url] = { longestMs: longest, worstBurstMs: worst };
      mkdirSync(resolve(RESULTS, '..'), { recursive: true });
      writeFileSync(RESULTS, `${JSON.stringify(measured, null, 2)}\n`);
      expect(worst, `worst scroll or mutation burst on ${url}`).toBeLessThanOrEqual(
        BURST_BUDGET_MS,
      );
    }
  });
});
