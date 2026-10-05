// The one place GST is decided. The business is not GST-registered, so the rate is 0 until the owner sets GST_RATE
// (decimal, e.g. 0.18) after registering. Every amount that is charged, stored or compared goes through amountWithTax.
const MAX_RATE = 0.28;
let warned = null;

// Read per call, not at load, so a bad value is handled the same everywhere and tests can flip the env.
const gstRate = () => {
  const raw = process.env.GST_RATE;
  if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0 && n <= MAX_RATE) return n;
  if (warned !== raw) { warned = raw; console.error(`[tax] GST_RATE=${JSON.stringify(raw)} is not a number between 0 and ${MAX_RATE}; using 0 (no GST)`); }
  return 0;
};

// Whole rupees the customer pays for a listed price. Rate 0 returns the price untouched.
const amountWithTax = (price) => Math.round(price * (1 + gstRate()));

module.exports = { gstRate, amountWithTax };
