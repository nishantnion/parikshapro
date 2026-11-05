import { useState } from 'react';
import { Printer, Copy, Share2, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import Sheet from './Sheet';
import { IS_NATIVE } from '../config';
import { BUSINESS } from '../legal/business';
import { receiptRows, receiptText, gstLabel } from '../lib/receipt';

// A payment receipt, read in place. Data is GET /payments/invoice/:id (owner-only, successful payments only), the same invoice the
// confirmation email is built from.
//
// Save as PDF = window.print() with the print stylesheet in sheet.css (web and any browser). The Android WebView cannot print a page, so
// the native build offers Share (the system share sheet) and Copy instead. Both are plain text of the same rows.
const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to the old way */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
};

export default function ReceiptSheet({ invoice, onClose }) {
  const [busy, setBusy] = useState(false);
  const rows = receiptRows(invoice);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => { if (await copyText(receiptText(invoice))) toast.success('Receipt details copied'); else toast.error('Could not copy. Take a screenshot instead.'); };
  // The print stylesheet applies only while body has .pp-printing (sheet.css), so Ctrl+P elsewhere is never blank.
  const printIt = () => {
    const done = () => { document.body.classList.remove('pp-printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    document.body.classList.add('pp-printing');
    window.print();
  };
  const share = async () => {
    if (busy) return;
    setBusy(true);
    try { await navigator.share({ title: `RankDesk receipt ${invoice.number || ''}`.trim(), text: receiptText(invoice) }); }
    catch (e) { if (e?.name !== 'AbortError') toast.error('Could not share. Use Copy instead.'); }
    setBusy(false);
  };

  return (
    <Sheet title={gstLabel(invoice)} onClose={onClose} label="Receipt">
      <div className="rc-brand">{BUSINESS.legalName} <span style={{ color: 'var(--ink-3)', fontWeight: 'var(--w-reg)' }}>· {BUSINESS.brand}</span></div>
      <dl className="rc-rows">
        {rows.map(r => (
          <div key={r.k} className={`rc-row${r.total ? ' rc-total' : ''}`}><dt>{r.k}</dt><dd>{r.v}</dd></div>
        ))}
      </dl>
      <div className="rc-foot">Questions about this payment: {BUSINESS.supportEmail}</div>

      <div className="pp-sheet-actions pp-no-print">
        {!IS_NATIVE && <button type="button" className="pp-btn pp-btn-primary" onClick={printIt}><Printer size={18} /> Print / Save as PDF</button>}
        {IS_NATIVE && canShare && <button type="button" className="pp-btn pp-btn-primary" disabled={busy} onClick={share}><Share2 size={18} /> Share receipt</button>}
        <button type="button" className={`pp-btn ${IS_NATIVE && canShare ? 'pp-btn-ghost' : IS_NATIVE ? 'pp-btn-primary' : 'pp-btn-ghost'}`} onClick={copy}><Copy size={18} /> Copy details</button>
        {invoice.razorpay_invoice_url && <a className="pp-btn pp-btn-ghost" href={invoice.razorpay_invoice_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} /> Open Razorpay invoice</a>}
      </div>
    </Sheet>
  );
}
