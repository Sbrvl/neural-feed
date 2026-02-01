#!/usr/bin/env node
/**
 * Bundle-size budgets (spec section 18, D45), checked on the built extension:
 *   - each content script: at most 60 kB gzipped;
 *   - the popup: at most 80 kB of JS gzipped, the scripts and preloaded chunks of popup.html;
 *   - every other extension page (dashboard, block page): at most 150 kB of JS gzipped;
 *   - the extension zip: at most 9 MB.
 * A budget exceeded fails the run. Each size is also compared with perf/baselines.json, for the
 * record in docs/performance.md; a change there alone never fails.
 *
 *   pnpm --filter neuralfeed-extension zip && node scripts/perf/size.mjs [--update]
 *
 * --update writes the measured sizes to perf/baselines.json. kB is 1,000 bytes, MB 1,000,000.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUTPUT = join(ROOT, 'extension', '.output');
const BUILD = join(OUTPUT, 'chrome-mv3');
const BASELINES = join(ROOT, 'perf', 'baselines.json');
const RESULTS = join(ROOT, 'perf', 'results', 'size.json');

const KB = 1_000;
const BUDGET = { content: 60 * KB, popup: 80 * KB, page: 150 * KB, zip: 9_000 * KB };

const gzipped = (path) => gzipSync(readFileSync(path), { level: 9 }).length;

/** The JS a page loads before it can run: its module scripts and their preloaded chunks. */
function pageScripts(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  const preloads = [...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*>/g)].flatMap(
    (m) => /\bhref="([^"]+)"/.exec(m[0])?.[1] ?? [],
  );
  return [...new Set([...scripts, ...preloads])].filter((src) => src.endsWith('.js'));
}

function measure() {
  if (!existsSync(BUILD)) throw new Error(`No build at ${BUILD}: run the extension's zip first.`);
  const rows = [];
  const contentDir = join(BUILD, 'content-scripts');
  const contentScripts = existsSync(contentDir)
    ? readdirSync(contentDir).filter((name) => name.endsWith('.js'))
    : [];
  if (contentScripts.length === 0) throw new Error('The build has no content script.');
  for (const name of contentScripts)
    rows.push({
      name: `content-scripts/${name}`,
      bytes: gzipped(join(contentDir, name)),
      budget: BUDGET.content,
    });

  for (const page of readdirSync(BUILD).filter((name) => name.endsWith('.html'))) {
    const scripts = pageScripts(readFileSync(join(BUILD, page), 'utf8'));
    const bytes = scripts.reduce((sum, src) => sum + gzipped(join(BUILD, src)), 0);
    rows.push({ name: page, bytes, budget: page === 'popup.html' ? BUDGET.popup : BUDGET.page });
  }

  const zips = readdirSync(OUTPUT).filter((name) => name.endsWith('-chrome.zip'));
  if (zips.length !== 1) throw new Error(`Expected one extension zip in ${OUTPUT}.`);
  rows.push({
    name: 'extension zip',
    bytes: statSync(join(OUTPUT, zips[0])).size,
    budget: BUDGET.zip,
  });
  return rows;
}

const format = (bytes) => `${(bytes / KB).toFixed(1)} kB`;

const rows = measure();
const baselines = JSON.parse(readFileSync(BASELINES, 'utf8'));
const sizes = Object.fromEntries(rows.map(({ name, bytes }) => [name, bytes]));
mkdirSync(dirname(RESULTS), { recursive: true });
writeFileSync(RESULTS, `${JSON.stringify(sizes, null, 2)}\n`);

let over = 0;
for (const { name, bytes, budget } of rows) {
  const baseline = baselines.size[name];
  const delta =
    baseline === undefined
      ? 'new'
      : `${bytes - baseline >= 0 ? '+' : ''}${format(bytes - baseline)}`;
  const ok = bytes <= budget;
  if (!ok) over++;
  console.log(
    `${ok ? 'ok  ' : 'OVER'} ${name.padEnd(32)} ${format(bytes).padStart(10)} / ${format(budget).padStart(10)}  (${delta} vs baseline)`,
  );
}

if (process.argv.includes('--update')) {
  baselines.size = sizes;
  writeFileSync(BASELINES, `${JSON.stringify(baselines, null, 2)}\n`);
  console.log(`Wrote the sizes to ${BASELINES}.`);
}
if (over > 0) {
  console.error(
    `${over} bundle(s) over budget (spec section 18). Record a reason in docs/performance.md or shrink them.`,
  );
  process.exit(1);
}
