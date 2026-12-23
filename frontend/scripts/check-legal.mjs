// Lists every owner-supplied business detail that is still null in src/legal/business.js.
//   npm run check:legal
// Exits 1 while anything is missing, 0 when the legal pages are fully filled in. Deliberately
// NOT part of `npm run build`: an unfilled field must not block a deploy, but it must not be
// forgotten either.
import { BUSINESS } from '../src/legal/business.js';

const empty = (v) => v === null || v === undefined || v === '';
const missing = [];
for (const [key, value] of Object.entries(BUSINESS)) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (empty(v)) missing.push(`${key}.${k}`);
  } else if (empty(value)) missing.push(key);
}

if (missing.length) {
  console.error(`src/legal/business.js: ${missing.length} detail(s) still missing. The legal pages hide these rows until they are set:\n`);
  for (const m of missing) console.error(`  - ${m}`);
  console.error('\nAsk the owner for the values and fill them in. Never use a placeholder.');
  process.exit(1);
}
console.log('src/legal/business.js: all business details are set.');
