import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';

// ── TRANSACTIONS ──────────────────────────────────────────────────────────────
export default function AdminTransactions() {
  const [transactions, setTransactions] = useState([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState('');
  // Payments captured after the account was deleted: owed back, refunded by hand, then set 'refunded'
  // (backend/routes/payments.js, PAID AFTER DELETION and claimTransaction).
  const [refundOnly, setRefundOnly] = useState(false);

  useEffect(() => {
    adminAPI.transactions({ limit: 30, status: filter || undefined, refund_due: refundOnly ? 'true' : undefined }).then(r => {
      setTransactions(r.data.transactions);
      setTotal(r.data.total);
    }).catch(() => {});
  }, [filter, refundOnly]);

  const totalRevenue = transactions.filter(t => t.status === 'success' && !t.refund_due).reduce((s, t) => s + (t.amount_with_gst || t.amount || 0), 0);

  return (
    <div>
      <div className="flex gap-12 mb-16">
        <select className="input select" style={{ width: 160 }} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All Status</option>
          <option value="success">Success</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
        <label className="flex gap-8 text-sm" style={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={refundOnly} onChange={e => setRefundOnly(e.target.checked)} /> Refund due
        </label>
        <div className="stat-card card-sm" style={{ flex: 1 }}>
          <span className="text-muted text-sm">Showing {transactions.length} / {total} • Revenue: </span>
          <strong className="text-accent">₹{Math.round(totalRevenue)}</strong>
        </div>
      </div>

      <div className="card">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr><th>Date</th><th>User</th><th>Type</th><th>Amount</th><th>Status</th><th>Invoice</th></tr>
            </thead>
            <tbody>
              {transactions.map(t => (
                <tr key={t.id}>
                  <td className="text-xs text-muted">{new Date(t.created_at).toLocaleDateString('en-IN')}</td>
                  <td>
                    <div className="text-sm bold">{t.User?.name}</div>
                    <div className="text-xs text-muted">{t.User?.email}</div>
                  </td>
                  <td className="text-sm">{t.metadata?.description || t.type}</td>
                  <td className="font-mono text-accent">₹{t.amount_with_gst || t.amount}</td>
                  <td>
                    <span className={`badge ${t.status === 'success' ? 'badge-green' : t.status === 'pending' ? 'badge-gold' : 'badge-red'}`}>{t.status}</span>
                    {t.refund_due && t.status !== 'refunded' && <span className="badge badge-red" style={{ marginLeft: 6 }} title="Captured after the account was deleted. Refund in Razorpay, then set status to refunded.">Refund due</span>}
                  </td>
                  <td className="text-xs font-mono">{t.invoice_number}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
