// Runs every tests/*.test.js (each exports `runner`) – node only, no browser needed.
import { readdirSync } from 'fs';
import { resolve } from 'path';

const dir = resolve('tests');
const files = readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort();
let failed = 0;
for (const f of files) {
  console.log(`\n=================================\n${f}\n=================================\n`);
  const { runner } = await import(resolve(dir, f));
  // TestRunner.run() calls process.exit(1) on failure; intercept to keep going and report a total
  const exit = process.exit;
  process.exit = (code) => { if (code) failed++; };
  await runner.run();
  process.exit = exit;
}
if (failed) { console.error(`\n${failed} test file(s) had failures`); process.exit(1); }
console.log('\nAll test files passed');
