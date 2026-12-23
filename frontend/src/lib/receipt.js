// A payment receipt as lines, from the object GET /payments/invoice/:id returns. Pure, so the rules (GST line only when GST was
// charged, IST dates, plain-text copy) are testable. Money is whole rupees in the API (`amount` pre-tax, `gst`, `total`).
import { BUSINESS } from '../legal/business.js';

// Always with the year (a receipt outlives the week), always IST whatever the phone's zone is.
const istStamp = (d) => { const t = new Date(d); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }); };

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const has = (n) => Number.isFinite(Number(n));

// [{ k, v, total? }] in display order. Rows with nothing to show are left out, never printed as "undefined".
export const receiptRows = (inv) => {
  const i = inv || {};
  const rows = [];
  if (i.number) rows.push({ k: 'Invoice no.', v: i.number });
  if (istStamp(i.date)) rows.push({ k: 'Date', v: `${istStamp(i.date)} IST` });
  if (i.user?.name) rows.push({ k: 'Billed to', v: i.user.name });
  if (i.description) rows.push({ k: 'Item', v: i.description });
  const gst = Number(i.gst) || 0;
  if (gst > 0 && has(i.amount)) rows.push({ k: 'Amount before GST', v: rupees(i.amount) }, { k: 'GST', v: rupees(gst) });
  const total = has(i.total) ? i.total : i.amount;
  if (has(total)) rows.push({ k: 'Total paid', v: rupees(total), total: true });
  if (i.payment_id) rows.push({ k: 'Payment ID', v: i.payment_id });
  rows.push({ k: 'Status', v: 'Paid' });   // /invoice only answers for a successful transaction
  return rows;
};

export const receiptText = (inv) => [
  `${BUSINESS.legalName} (RankDesk) - ${gstLabel(inv)}`,
  ...receiptRows(inv).map(r => `${r.k}: ${r.v}`),
  `Support: ${BUSINESS.supportEmail}`,
].join('\n');

export const gstLabel = (inv) => ((Number(inv?.gst) || 0) > 0 ? 'Tax invoice' : 'Payment receipt');
