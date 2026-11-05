import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useLoading } from '../hooks/useLoading';
import { paymentAPI } from '../api';
import toast from 'react-hot-toast';
import { PLAN_COLORS } from './shared';
import { PAYMENTS_LIVE, CAN_BUY, IS_NATIVE } from '../config';
import { checkoutOptions } from '../lib/razorpay';
import { orderedPlans, freeExpiry, formatStamp, firstTutorPlan, testsLeft, packExpired, PLAN_RANK, planCta, PACK_TESTS_NOTE, FREE_EXPIRY_NOTE, FREE_TUTOR_PHRASE } from '../legal/facts';
import { planFeatures } from '../legal/planFeatures';
import FeatureList from '../legal/FeatureList';
import { useCatalogue } from '../lib/catalogue';
import ReceiptSheet from '../components/ReceiptSheet';
import PlanIcon from '../components/PlanIcon';

// ── BILLING ───────────────────────────────────────────────────────────────────
// Web-only: the route is not registered in the Android app (routes.jsx) and every link to it is
// hidden there. Buying is gated by CAN_BUY (PAYMENTS_LIVE on the web); while it is off this page
// lists the plans but sells nothing.
export default function Billing() {
  const { user, refreshUser } = useAuth();
  const { show: showLoader, hide: hideLoader } = useLoading();
  const [plans, setPlans] = useState({});
  const [plansState, setPlansState] = useState('loading'); // loading | ready | error
  const [gstRate, setGstRate] = useState(0); // from the API: 0 means prices are final amounts
  const [history, setHistory] = useState([]);
  const [buying, setBuying] = useState(null);
  const [receipt, setReceipt] = useState(null);       // the invoice shown in the sheet
  const [receiptBusy, setReceiptBusy] = useState(null); // id of the receipt being fetched: further taps are ignored until it answers
  const olympiad = useCatalogue().olympiad.length > 0; // olympiad series are listed only while the flag is on

  // Prices, test counts, validity and the tutor flag all come from GET /payments/plans (the object
  // checkout charges from), so this page cannot show a number the customer is not billed.
  const fetchPlans = () => paymentAPI.plans()
    .then(r => { setPlans(r.data.plans || {}); setGstRate(Number.isFinite(r.data.gst_rate) ? r.data.gst_rate : 0); setPlansState('ready'); })
    .catch(() => setPlansState('error'));
  const loadPlans = () => { setPlansState('loading'); fetchPlans(); };

  useEffect(() => {
    fetchPlans();
    paymentAPI.history().then(r => setHistory(r.data.transactions || [])).catch(() => {});
  }, []);

  // One tap, one result: the sheet opens, or one error toast. Taps while it loads do nothing (the button shows it is busy).
  const openReceipt = async (id) => {
    if (receiptBusy) return;
    setReceiptBusy(id);
    try { setReceipt((await paymentAPI.invoice(id)).data.invoice); }
    catch (err) { toast.error(err.response?.data?.error || 'Could not load the receipt. Check your connection and try again.'); }
    setReceiptBusy(null);
  };

  const withGst = (price) => Math.round(price * (1 + gstRate));

  const buy = async (planId, plan) => {
    if (!CAN_BUY) return;
    setBuying(planId);
    showLoader('Creating your order...');
    try {
      const orderRes = await paymentAPI.createOrder({ type: 'plan_purchase', plan_id: planId });
      hideLoader();
      if (orderRes.data.mock_mode) {
        showLoader('Activating plan...');
        const m = await paymentAPI.mockComplete({ transaction_id: orderRes.data.transaction_id });
        await refreshUser();
        hideLoader();
        if (m.data?.activated === false) toast.error('The plan could not be activated.'); else toast.success(`✅ ${plan.name} activated!`);
        paymentAPI.history().then(r => setHistory(r.data.transactions || [])).catch(() => {});
      } else {
        if (!window.Razorpay) {
          toast.error('Payment gateway failed to load. Please refresh the page and try again.');
          setBuying(null);
          return;
        }
        const options = {
          key: orderRes.data.key_id, amount: orderRes.data.amount, currency: 'INR',
          name: 'RankDesk', description: plan.name, order_id: orderRes.data.order_id,
          handler: async (response) => {
            showLoader('Verifying payment...');
            try {
              const v = await paymentAPI.verify({ ...response, transaction_id: orderRes.data.transaction_id });
              await refreshUser();
              paymentAPI.history().then(r => setHistory(r.data.transactions || [])).catch(() => {});
              if (v.data?.activated === false) toast.error('Your payment was received but the plan could not be activated. Our support team will refund it; contact us if you do not see the refund.', { duration: 9000 });
              else toast.success(`✅ ${plan.name} activated!`);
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
        new window.Razorpay(checkoutOptions(options, IS_NATIVE)).open();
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

  // Display-only flags. Every number on a card (price, tests, validity, tutor) is read from
  // `plans`; nothing about a plan's size or length is written here. The line-up and its order
  // are the same as on the Pricing page (orderedPlans).
  const PLAN_DISPLAY = orderedPlans(plans).map(([id, pl]) => {
    return {
      id, label: pl.name, basePrice: pl.price,
      popular: id === 'monthly',
      highlight: `${pl.tests} mock tests`,
      // The bullets come from legal/planFeatures.js, the one list Pricing and the landing page use too (validity and tutor are read from the plan).
      features: planFeatures(pl, { olympiad }),
    };
  });

  // A plan counts only while its expiry is in the future (the backend does the same: an expired
  // plan falls back to free: Easy papers only, no tutor unless the free window is open). Past that the student ranks as free,
  // so every plan is open to buy again.
  const paidType = user?.plan_type && user.plan_type !== 'free' ? user.plan_type : null;
  const planExpired = packExpired(user);
  const activePlan = paidType && !planExpired ? paidType : 'free';
  const currentRank = PLAN_RANK[activePlan] ?? 0;
  const gstPct = Math.round(gstRate * 100);
  const when = (d) => new Date(d).toLocaleDateString('en-IN');
  const planName = (id) => (plans[id]?.name || id).toUpperCase(); // display names (e.g. '3 Month Pack' for `semester`) come from the API
  const fx = freeExpiry(user);
  const tutorPlan = firstTutorPlan(plans);

  // While a pack is running, every pack can be bought: the same one renews it, any other adds its tests (the later end date applies, backend activatePlan).
  const getPlanAction = (p) => (activePlan === p.id ? 'current' : 'upgrade');

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">BILLING & PLANS</div><div className="page-sub">{gstPct > 0 ? 'Prices are before GST; GST is added at checkout' : 'Prices are final amounts; no extra tax is added at checkout'} • Powered by Razorpay</div></div>

      {!PAYMENTS_LIVE && <div className="card mb-24 text-sm" role="status">Purchases open soon. You can see what each package includes below.</div>}

      <div className="card mb-24" style={{ borderColor: PLAN_COLORS[activePlan] || 'var(--accent)' }}>
        <div className="flex-between">
          <div>
            <div className="bold text-lg">Current Plan: <span style={{ color: PLAN_COLORS[activePlan] || 'var(--accent)' }}>{planName(activePlan)}</span></div>
            <div className="text-muted text-sm mt-4">{testsLeft(user)} tests remaining{activePlan !== 'free' && user?.plan_expiry ? ` • tests and Medium, Hard and Adaptive papers until ${when(user.plan_expiry)}` : ''}</div>
            {fx && <div className="text-muted text-sm mt-4">{fx.expired ? `Your free tests expired on ${formatStamp(fx.ms)}. Buy a package to continue.` : `Free tests expire on ${formatStamp(fx.ms)}. ${FREE_EXPIRY_NOTE}`}</div>}
            {planExpired && <div className="text-muted text-sm mt-4">Your {planName(paidType)} package ended on {when(user.plan_expiry)}. {Number(user.tests_expired) > 0 ? `The ${user.tests_expired} test${Number(user.tests_expired) === 1 ? '' : 's'} left on it ended with it. ` : 'Tests left when a package ends expire. '}You can buy a package again below.</div>}
          </div>
          {planExpired ? <span className="badge badge-gold">Expired</span> : <span className="badge badge-green">● Active</span>}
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
          const cta = planCta(activePlan, p.id, CAN_BUY);
          return (
          <div key={p.id} className="card" style={{
            borderColor: isCurrent ? color : 'var(--border)',
            position: 'relative',
            display: 'flex', flexDirection: 'column',
            background: isCurrent ? `${color}0d` : undefined,
          }}>
            {/* Badge */}
            {p.popular && currentRank === 0 && <div style={{ position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: 'var(--accent)', color: '#000', fontSize: 10, fontWeight: 800, padding: '3px 12px', borderRadius: 20, whiteSpace: 'nowrap' }}>⭐ POPULAR</div>}
            {action === 'upgrade' && currentRank > 0 && PLAN_RANK[p.id] === currentRank + 1 && <div style={{ position: 'absolute', top: -12, left: '50%', transform: 'translateX(-50%)', background: '#00d4aa', color: '#000', fontSize: 10, fontWeight: 800, padding: '3px 12px', borderRadius: 20, whiteSpace: 'nowrap' }}>⬆ NEXT STEP</div>}

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, fontWeight: 700, letterSpacing: 0.5, marginBottom: 2 }}>
              <PlanIcon id={p.id} color={color} />
              <span style={{ minWidth: 0 }}>{p.label}</span>
            </div>

            {/* Price */}
            <div style={{ fontSize: 28, fontWeight: 700, color, lineHeight: 1, margin: '8px 0 2px' }}>₹{p.basePrice}</div>
            {gstPct > 0 ? <div className="text-muted" style={{ fontSize: 11, marginBottom: 4 }}>+ {gstPct}% GST = ₹{finalPrice}</div> : <div style={{ marginBottom: 4 }} />}

            {/* Highlight */}
            <div style={{ background: `${color}22`, color, fontWeight: 800, fontSize: 13, borderRadius: 6, padding: '5px 10px', marginBottom: 12, display: 'inline-block', alignSelf: 'flex-start' }}>
              {p.highlight}
            </div>

            {/* Features */}
            <div style={{ flex: 1, marginBottom: 16 }}><FeatureList items={p.features} /></div>

            {/* CTA */}
            {cta === 'current' ? (
              <button className="btn btn-secondary btn-sm btn-full" disabled>✅ Current Plan</button>
            ) : cta === 'soon' ? (
              <button className="btn btn-secondary btn-sm btn-full" disabled>Purchases open soon</button>
            ) : (
              <button
                className="btn btn-primary btn-sm btn-full"
                style={{ background: color, color: '#000', fontWeight: 800, border: 'none' }}
                onClick={() => buy(p.id, plans[p.id])}
                disabled={buying === p.id}
              >
                {buying === p.id ? '⏳ Processing...' : `${{ renew: 'Renew', add: 'Add this pack', buy: 'Buy Now' }[cta]} — ₹${finalPrice}`}
              </button>
            )}
          </div>
          );
        })}
      </div>

      {PLAN_DISPLAY.length > 0 && (
        <div className="text-muted text-sm mb-24">
          {PACK_TESTS_NOTE}{' '}
          AI-generated practice papers can contain mistakes; see our <Link to="/refund" style={{ color: 'var(--accent)' }}>Refund policy</Link> and <Link to="/terms" style={{ color: 'var(--accent)' }}>Terms</Link>.
        </div>
      )}

      <div className="card mb-24">
        <div className="bold mb-12">Included with every account</div>
        <div className="text-sm text-muted mb-8">These come with every account, free or paid. A paid plan adds more tests and unlocks Medium, Hard and Adaptive papers while it is active; free accounts take Easy papers.</div>
        <ul className="text-sm" style={{ margin: 0, paddingLeft: 18 }}>
          <li>AI-generated mock tests with scoring</li>
          <li>AI analysis of each test you finish</li>
          <li>Rankings among RankDesk students</li>
          <li>AI analysis and worked solutions for every test, study material and the student forum</li>
        </ul>
        {tutorPlan && <div className="text-sm text-muted mt-8">The AI Tutor is included in {tutorPlan.name} and above, and open to a free account {FREE_TUTOR_PHRASE}.</div>}
      </div>

      <div className="card mb-24">
        <div className="bold mb-12">💳 Payment Methods</div>
        <div className="flex gap-8 wrap">
          {['UPI', 'GPay', 'PhonePe', 'Credit Card', 'Debit Card', 'Net Banking', 'Wallets'].map(m => <span key={m} className="badge badge-blue">{m}</span>)}
        </div>
        <div className="text-muted text-sm mt-8">Powered by Razorpay • Payment receipt provided</div>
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
              <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th><th>Receipt</th></tr></thead>
              <tbody>
                {history.map(t => (
                  <tr key={t.id}>
                    <td className="text-sm">{new Date(t.created_at).toLocaleDateString('en-IN')}</td>
                    <td className="text-sm">{t.metadata?.description || t.type}</td>
                    <td className="text-sm text-accent">₹{t.amount_with_gst || t.amount}</td>
                    <td><span className={`badge ${t.status === 'success' ? 'badge-green' : t.status === 'pending' ? 'badge-gold' : 'badge-red'}`}>{t.status}</span></td>
                    <td>{t.status === 'success'
                      ? <button className="btn btn-ghost btn-sm" aria-label="View receipt" disabled={!!receiptBusy} onClick={() => openReceipt(t.id)}>{receiptBusy === t.id ? '…' : '📄'}</button>
                      : <span className="text-muted text-sm" title="A receipt exists for successful payments only">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {receipt && <ReceiptSheet invoice={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}
