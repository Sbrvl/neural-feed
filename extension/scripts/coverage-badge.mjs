// Turns a Vitest json-summary into a shields.io endpoint badge.
// Usage: node scripts/coverage-badge.mjs coverage/coverage-summary.json > badge.json
import { readFile } from 'node:fs/promises';

const [summaryPath] = process.argv.slice(2);
if (!summaryPath) throw new Error('Pass the path to coverage-summary.json.');
const { total } = JSON.parse(await readFile(summaryPath, 'utf8'));
const percent = Math.floor(total.lines.pct);
const color = percent >= 80 ? 'brightgreen' : percent >= 60 ? 'yellow' : 'orange';
process.stdout.write(
  JSON.stringify({ schemaVersion: 1, label: 'extension coverage', message: `${percent}%`, color }),
);
