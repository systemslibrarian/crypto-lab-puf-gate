// Compressed-size budget for the shipped bundle. Keeps the lab's performance
// advantage from silently eroding. Run after `npm run build`.
//
// The exhibits keep their original limits: 35 kB of JavaScript (the page and its
// training worker) and 10 kB of CSS. The Python Challenge is loaded only when its
// tab opens, so its files have limits of their own instead of hiding in that
// budget. A file that belongs to no budget fails the check.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const BUDGETS = [
  { name: 'JS', limit: 35 * 1024, match: /^(index|worker)-.*\.js$/ },
  { name: 'CSS', limit: 10 * 1024, match: /^index-.*\.css$/ },
  { name: 'deferred Challenge JS', limit: 30 * 1024, match: /^student-challenge-.*\.js$/ },
  { name: 'deferred Challenge CSS', limit: 5 * 1024, match: /^student-challenge-.*\.css$/ },
  { name: 'deferred Python loader JS', limit: 12 * 1024, match: /^runtime-.*\.js$/ },
]; // gzip bytes
const assetsDir = join('dist', 'assets');

let files;
try {
  files = readdirSync(assetsDir);
} catch {
  console.error('No dist/assets — run `npm run build` first.');
  process.exit(1);
}

const totals = new Map(BUDGETS.map((b) => [b.name, { used: 0, count: 0 }]));
let failed = false;
for (const f of files) {
  if (!/\.(js|css)$/.test(f)) continue;
  const budget = BUDGETS.find((b) => b.match.test(f));
  const gz = gzipSync(readFileSync(join(assetsDir, f))).length;
  console.log(`  ${f}: ${(gz / 1024).toFixed(2)} kB gzip`);
  if (!budget) {
    console.log(`FAIL ${f} belongs to no budget`);
    failed = true;
    continue;
  }
  const total = totals.get(budget.name);
  total.used += gz;
  total.count += 1;
}

for (const { name, limit } of BUDGETS) {
  const { used, count } = totals.get(name);
  const ok = count > 0 && used <= limit;
  failed ||= !ok;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${(used / 1024).toFixed(2)} kB / ${(limit / 1024).toFixed(0)} kB gzip budget (${count} file${count === 1 ? '' : 's'})`);
}
process.exit(failed ? 1 : 0);
