// scripts/checkline.ts
// Track D verification: parse fixtures/checkout.diff and assert the added
// `stripe.subscriptions.retrieve(...)` call is NEW-FILE line 47 (matches the UI
// "Line 47" beat and fixtures/expectedAnalysis.json). PLAN.md §10.3 / §15.
//
// Run:  cd web && npx tsx scripts/checkline.ts
// Exits non-zero (and prints the real line) if the offsets are wrong.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseUnifiedDiff } from '../src/lib/diff';

const __dirname = dirname(fileURLToPath(import.meta.url));
const diffPath = resolve(__dirname, '../fixtures/checkout.diff');
const diff = readFileSync(diffPath, 'utf8');

const parsed = parseUnifiedDiff(diff);

const NEEDLE = 'stripe.subscriptions.retrieve';
const EXPECTED_LINE = 47;

const checkout = parsed.find((f) => f.filePath.endsWith('checkout.ts'));
if (!checkout) {
  console.error('FAIL: no app/api/checkout.ts file in parsed diff');
  console.error('Parsed files:', parsed.map((f) => f.filePath));
  process.exit(1);
}

const hit = checkout.lines.find((l) => l.text.includes(NEEDLE));
if (!hit) {
  console.error(`FAIL: could not find "${NEEDLE}" in parsed lines`);
  console.error('Lines:', checkout.lines);
  process.exit(1);
}

console.log(`Parsed ${parsed.length} file(s).`);
console.log(`File: ${checkout.filePath}  (+${checkout.additions} / -${checkout.deletions})`);
console.log('New-file lines:');
for (const l of checkout.lines) {
  console.log(`  ${l.n}: [${l.kind}] ${l.text}`);
}
console.log(`\nvalidLines: ${[...checkout.validLines].sort((a, b) => a - b).join(', ')}`);
console.log(`\n"${NEEDLE}" is on NEW-FILE line ${hit.n} (kind: ${hit.kind}).`);

if (hit.n !== EXPECTED_LINE) {
  console.error(
    `\nFAIL: expected line ${EXPECTED_LINE}, got ${hit.n}. ` +
      `Tune the @@ offsets in fixtures/checkout.diff until the retrieve line is ${EXPECTED_LINE}.`,
  );
  process.exit(1);
}

if (!checkout.validLines.has(EXPECTED_LINE)) {
  console.error(`\nFAIL: line ${EXPECTED_LINE} is not in validLines.`);
  process.exit(1);
}

console.log(`\nPASS: demo bug is on line ${EXPECTED_LINE}, and ${EXPECTED_LINE} is citable.`);
process.exit(0);
