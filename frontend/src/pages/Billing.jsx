import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useLoading } from '../hooks/useLoading';
import { paymentAPI } from '../api';
import toast from 'react-hot-toast';
import { PLAN_COLORS } from './shared';
import { UNCAPPED_TESTS, validityText } from '../legal/facts';

// ── BILLING ───────────────────────────────────────────────────────────────────
// Web-only — excluded from the native route table (docs/app-scope-mobile.md §1.2).
export default function Billing() {
  const { user, refreshUser } = useAuth();
  const { show: showLoader, hide: hideLoader } = useLoading();
  const [plans, setPlans] = useState({});
  const [plansState, setPlansState] = useState('loading'); // loading | ready | error
  const [gstRate, setGstRate] = useState(0.18);
  const [history, setHistory] = useState([]);
  const [buying, setBuying] = useState(null);

  // Prices, test counts, validity and daily cap all come from GET /payments/plans (the object
  // checkout charges from), so this page cannot show a number the customer is not billed.
  const fetchPlans = () => paymentAPI.plans()
    .then(r => { setPlans(r.data.plans || {}); setGstRate(r.data.gst_rate || 0.18); setPlansState('ready'); })
    .catch(() => setPlansState('error'));
  const loadPlans = () => { setPlansState('loading'); fetchPlans(); };

  useEffect(() => {
    fetchPlans();
    paymentAPI.history().then(r => setHistory(r.data.transactions)).catch(() => {});
  }, []);

  const withGst = (price) => Math.round(price * (1 + gstRate));

  const buy = async (planId, plan) => {
    setBuying(planId);
    showLoader('Creating your order...');
    try {
      const orderRes = await paymentAPI.createOrder({ type: 'plan_purchase', plan_id: planId });
      hideLoader();
      if (orderRes.data.mock_mode) {
        showLoader('Activating plan...');
        await paymentAPI.mockComplete({ transaction_id: orderRes.data.transaction_id });
        await refreshUser();
        hideLoader();
        toast.success(`✅ ${plan.name} activated!`);
        paymentAPI.history().then(r => setHistory(r.data.transactions)).catch(() => {});
      } else {
        if (!window.Razorpay) {
          toast.error('Payment gateway failed to load. Please refresh the page and try again.');
          setBuying(null);
          return;
        }
        const options = {
          key: orderRes.data.key_id, amount: orderRes.data.amount, currency: 'INR',
          name: 'ParikshaPro', description: plan.name, order_id: orderRes.data.order_id,
          handler: async (response) => {
            showLoader('Verifying payment...');
            try {
              await paymentAPI.verify({ ...response, transaction_id: orderRes.data.transaction_id });
              await refreshUser();
              paymentAPI.history().then(r => setHistory(r.data.transactions)).catch(() => {});
              toast.success(`✅ ${plan.name} activated!`);
            } catch {
              toast.error('Payment received but activation failed. Please contact support.');
            } finally {
              hideLoader();
            }
          },
          modal: { ondismiss: () => { setBuying(null); toast('Payment cancelled.', { icon: 'ℹ️' }); } },
          prefill: { name: user?.name, email: user?.email },
          theme: { color: '#f7b731' },
        };
        new window.Razorpay(options).open();
        return; // don't clear buying until modal closes
      }
    } catch (err) {
      hideLoader();
      const msg = err.response?.data?.error;
      if (err.response?.status === 401) toast.error('Session expired. Please log in again.');
      else if (err.response?.status === 400) toast.error(msg || 'Invalid request. Please try again.');
      else toast.error(msg || 'Payment failed. Please try again.');
    }
    setBuying(null);
  };

  // Display-only flags. Every number on a card (price, tests, validity, daily cap) is read from
  // `plans`; nothing about a plan's size or length is written here.
  const PLAN_ORDER = ['starter', 'monthly', 'semester', 'annual', 'elite'];
  const PLAN_DISPLAY = PLAN_ORDER.filter(id => plans[id] && Number.isFinite(plans[id].price)).map(id => {
    const pl = plans[id];
    const uncapped = pl.tests >= UNCAPPED_TESTS;
    const cap = Number.isFinite(pl.daily_cap) ? pl.daily_cap : null;
    return {
      id, label: pl.name, basePrice: pl.price, validity: validityText(pl.validity_days),
      popular: id === 'monthly', elite: id === 'elite',
      highlight: uncapped ? (cap ? `Up to ${cap} papers a day` : 'No fixed total') : `${pl.tests} mock tests`,
      features: [
        uncapped ? 'No fixed number of tests; your daily limit applies' : `${pl.tests} AI-generated mock tests in total`,
        ...(cap ? [`Up to ${cap} papers a day while the plan is active`] : []),
        `Valid for ${validityText(pl.validity_days)}`,
      ],
    };
  });

  const PLAN_RANK = { free: 0, starter: 1, monthly: 2, semester: 3, annual: 4, elite: 5 };
  const currentRank = PLAN_RANK[user?.plan_type] ?? 0;

  const getPlanAction = (p) => {
    const rank = PLAN_RANK[p.id] ?? 0;
    if (user?.plan_type === p.id) return 'current';
    if (rank < currentRank) return 'downgrade';
    return 'upgrade';
  };

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">BILLING & PLANS</div><div className="page-sub">GST included • Razorpay secure • All UPI/cards accepted</div></div>

      <div className="card mb-24" style={{ borderColor: PLAN_COLORS[user?.plan_type] || 'var(--accent)' }}>
        <div className="flex-between">
          <div>
            <div className="bold text-lg">Current Plan: <span style={{ color: PLAN_COLORS[user?.plan_type] || 'var(--accent)' }}>{user?.plan_type?.toUpperCase()}</span></div>
            <div className="text-muted text-sm mt-4">{user?.tests_remaining} tests remaining{user?.plan_expiry ? ` • Expires ${new Date(user.plan_expiry).toLocaleDateString('en-IN')}` : ''}</div>
          </div>
          <span className="badge badge-green">● Active</span>
        </div>
      </div>

      {plansState === 'loading' && <div className="card mb-24 text-muted" role="status" aria-busy="true">Loading plans...</div>}
      {plansState === 'error' && (
        <div className="card mb-24" role="alert">
          <div className="text-sm mb-12">We could not load the plans. Check your connection and try again.</div>
          <button className="btn btn-secondary btn-sm" onClick={loadPlans}>Try again</button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 20, marginBottom: 12 }}>
        {PLAN_DISPLAY.map(p => {
          const finalPrice = withGst(p.basePrice);
          const action = getPlanAction(p);
          const color = PLAN_COLORS[p.id] || 'var(--accent)';
          const isCurrent = action === 'current';
          return (
          <div key={p.id} className="card" style={{
            borderColor: isCurrent ? color : p.elite ? 'var(--accent3)' : 'var(--border)',
            position: 'relative',
            display: 'flex', flexDirection: 'column',
            background: isCurrent ? `${color}0d` : undefined,
          }}>
            {/* Badge */}
            {p.popular && currentRank === 0 && <div style={{ position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: 'var(--accent)', color: '#000', fontSize: 10, fontWeight: 800, padding: '3px 12px', borderRadius: 20, whiteSpace: 'nowrap' }}>⭐ POPULAR</div>}
            {action === 'upgrade' && currentRank > 0 && PLAN_RANK[p.id] === currentRank + 1 && <div style={{ position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: '#00d4aa', color: '#000', fontSize: 10, fontWeight: 800, padding: '3px 12px', borderRadius: 20, whiteSpace: 'nowrap' }}>⬆ NEXT STEP</div>}
            {p.elite && action === 'upgrade' && <div style={{ position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: PLAN_COLORS.elite, color: '#fff', fontSize: 10, fontWeight: 800, padding: '3px 12px', borderRadius: 20, whiteSpace: 'nowrap' }}>👑 BEST VALUE</div>}

            {/* Header */}
            <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 0.5, marginBottom: 2 }}>{p.label}</div>

            {/* Price */}
            <div style={{ fontSize: 28, fontWeight: 700, color, lineHeight: 1, margin: '8px 0 2px' }}>₹{p.basePrice}</div>
            <div className="text-muted" style={{ fontSize: 11, marginBottom: 4 }}>+ 18% GST = ₹{finalPrice}</div>

            {/* Highlight */}
            <div style={{ background: `${color}22`, color, fontWeight: 800, fontSize: 13, borderRadius: 6, padding: '5px 10px', marginBottom: 12, display: 'inline-block', alignSelf: 'flex-start' }}>
              {p.highlight} • {p.validity}
            </div>

            {/* Features */}
            <div style={{ flex: 1, marginBottom: 16 }}>
              {p.features.map((f, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text)', marginBottom: 6 }}>
                  <span style={{ color, fontWeight: 700, flexShrink: 0 }}>✓</span>
                  <span>{f}</span>
                </div>
              ))}
            </div>

            {/* CTA */}
            {isCurrent ? (
              <button className="btn btn-secondary btn-sm btn-full" disabled>✅ Current Plan</button>
            ) : action === 'downgrade' ? (
              <button className="btn btn-secondary btn-sm btn-full" disabled style={{ opacity: 0.4, cursor: 'not-allowed' }}>Not Available</button>
            ) : (
              <button
                className="btn btn-primary btn-sm btn-full"
                style={{ background: color, color: p.elite ? '#fff' : '#000', fontWeight: 800, border: 'none' }}
                onClick={() => buy(p.id, plans[p.id])}
                disabled={buying === p.id}
              >
                {buying === p.id ? '⏳ Processing...' : `Buy Now — ₹${finalPrice}`}
              </button>
            )}
          </div>
          );
        })}
      </div>

      {PLAN_DISPLAY.length > 0 && (
        <div className="text-muted text-sm mb-24">
          AI-generated practice papers can contain mistakes; see our <Link to="/refund" style={{ color: 'var(--accent)' }}>Refund policy</Link> and <Link to="/terms" style={{ color: 'var(--accent)' }}>Terms</Link>.
        </div>
      )}

      <div className="card mb-24">
        <div className="bold mb-12">Included with every account</div>
        <div className="text-sm text-muted mb-8">A paid plan adds more tests and a higher daily limit. These features are the same on the free plan and on every paid plan.</div>
        <ul className="text-sm" style={{ margin: 0, paddingLeft: 18 }}>
          <li>AI-generated mock tests with scoring</li>
          <li>AI analysis of each test you finish</li>
          <li>Rankings among ParikshaPro students</li>
          <li>AI tutor, study material and the student forum</li>
        </ul>
      </div>

      <div className="card mb-24">
        <div className="bold mb-12">💳 Payment Methods</div>
        <div className="flex gap-8 wrap">
          {['UPI', 'GPay', 'PhonePe', 'Credit Card', 'Debit Card', 'Net Banking', 'Wallets'].map(m => <span key={m} className="badge badge-blue">{m}</span>)}
        </div>
        <div className="text-muted text-sm mt-8">Powered by Razorpay • GST invoice provided</div>
        <div className="text-sm mt-8">
          <Link to="/pricing" style={{ color: 'var(--accent)' }}>Pricing details</Link>
          <span className="text-muted"> • </span>
          <Link to="/refund" style={{ color: 'var(--accent)' }}>Refund &amp; cancellation policy</Link>
        </div>
      </div>

      {history.length > 0 && (
        <div className="card">
          <div className="bold mb-16">📋 Transaction History</div>
          <div className="table-container">
            <table className="table">
              <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th><th>Invoice</th></tr></thead>
              <tbody>
                {history.map(t => (
                  <tr key={t.id}>
                    <td className="text-sm">{new Date(t.created_at).toLocaleDateString('en-IN')}</td>
                    <td className="text-sm">{t.metadata?.description || t.type}</td>
                    <td className="text-sm text-accent">₹{t.amount_with_gst || t.amount}</td>
                    <td><span className={`badge ${t.status === 'success' ? 'badge-green' : t.status === 'pending' ? 'badge-gold' : 'badge-red'}`}>{t.status}</span></td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => paymentAPI.invoice(t.id).then(r => toast.success(`Invoice: ${r.data.invoice.number}`))}>📄</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
