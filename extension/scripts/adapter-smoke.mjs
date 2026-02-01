// Builds a snippet that runs the NeuralFeed 3 feed adapters on the page you have open, for
// checking them on live, logged-in sites. It only reads the page. It prints: the platform,
// whether the page is a feed, the surface source, counts of items, unidentified items, items by
// source and by format, and items with an author, text or length; then up to eight samples with
// item key, source, format, a hash of the author handle, media length, text length and expanded
// state. It never prints post text, author handles or the page URL.
// Usage: node scripts/adapter-smoke.mjs, then paste .output/adapter-smoke.js into the DevTools
// console of a YouTube, TikTok, Instagram, LinkedIn, X or Reddit tab. See docs/manual-testing.md.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '.output/adapter-smoke');
// Vite comes with WXT; resolving it through WXT avoids a second copy as a direct dependency.
const vitePath = createRequire(createRequire(import.meta.url).resolve('wxt')).resolve('vite');
const { build } = await import(pathToFileURL(vitePath).href);

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: out,
    emptyOutDir: true,
    minify: true,
    lib: {
      entry: resolve(root, 'src/adapters/smoke.ts'),
      name: 'neuralFeedSmoke',
      formats: ['iife'],
      fileName: () => 'bundle.js',
    },
  },
});

const bundle = await readFile(resolve(out, 'bundle.js'), 'utf8');
const snippet = `${bundle}
(() => {
  const report = neuralFeedSmoke.smokeReport(document);
  if (!report) return console.warn('NeuralFeed smoke: no adapter for', location.host);
  const { samples, bySource, byFormat, ...totals } = report;
  console.log('NeuralFeed smoke: ' + report.platform);
  console.table(totals);
  console.table(bySource);
  console.table(byFormat);
  console.table(samples);
})();
`;
const target = resolve(root, '.output/adapter-smoke.js');
await writeFile(target, snippet);
console.log(
  `Wrote ${target} (${Math.round(snippet.length / 1024)} KB). Paste it into the console of a feed tab.`,
);
