// The one place GST is decided. The business is not GST-registered, so the rate is 0 until the owner sets GST_RATE
// (decimal, e.g. 0.18) after registering. Every amount that is charged, stored or compared goes through amountWithTax.
//
// !! BEFORE SETTING GST_RATE ABOVE 0: amountWithTax rounds the TOTAL to whole rupees, so the tax line is only
// !! approximately rate x price (Rs 49 at 18% charges Rs 58, a Rs 9 tax line, which is 18.4%, not 18%). A GST invoice
// !! must show the exact tax, so switch tax to paise rounding first (Razorpay amounts are already in paise), and
// !! change the stored amount columns/receipt to match. Until then the receipt prints the GST amount without a
// !! percentage unless the rounding happens to be exact (see utils/email.js).
const MAX_RATE = 0.28;
let warned = null;

// Read per call, not at load, so a bad value is handled the same everywhere and tests can flip the env.
const gstRate = () => {
  const raw = process.env.GST_RATE;
  if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0 && n <= MAX_RATE) return n;
  if (warned !== raw) { warned = raw; console.error(`[tax] ERROR: GST_RATE=${JSON.stringify(raw)} is not a number between 0 and ${MAX_RATE} (decimal, 0.18 = 18%). Falling back to 0: NO GST is being charged.`); }
  return 0;
};

// Whole rupees the customer pays for a listed price. Rate 0 returns the price untouched.
const amountWithTax = (price) => Math.round(price * (1 + gstRate()));

// Tax actually charged on a stored transaction. Read from the row, never recomputed from the current GST_RATE, so
// old rows keep their own figure and a rate change cannot rewrite history. A row with no total has no tax.
const taxOf = (t) => Math.max(0, Number(t.amount_with_gst ?? t.amount) - Number(t.amount));

gstRate(); // a bad GST_RATE is reported at boot, not on the first checkout

module.exports = { gstRate, amountWithTax, taxOf };
