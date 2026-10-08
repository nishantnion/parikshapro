import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { paymentAPI } from '../api';
import { useAuth } from '../hooks/useAuth';
import { PAYMENTS_LIVE, CAN_BUY, IS_NATIVE } from '../config';
import LegalPage from './LegalPage';
import { FREE_TESTS, FREE_TEST_DAYS, FREE_EXPIRY_NOTE, VALIDITY_NOTE, orderedPlans, firstTutorPlan, formatStamp, validityText } from './facts';
import { BUSINESS as B } from './business';

// Prices come from GET /api/payments/plans (backend/routes/payments.js PLANS) — the same
// object checkout charges from, so this table cannot drift from what a customer is billed.
// Nothing here hard-codes a price. The last good response is kept in localStorage so a
// patchy connection still shows prices (labelled with the date they were fetched); with no
// response and no saved copy the page says so rather than guessing.
const CACHE_KEY = 'pp_plans_cache';

const readCache = () => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    return c && c.plans && typeof c.plans === 'object' ? c : null;
  } catch { return null; }
};
const writeCache = (data) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...data, at: Date.now() })); } catch { /* private mode */ } };

const inr = (n) => `₹${n.toLocaleString('en-IN')}`;

// Same words as the Refund policy's three cases (see Refund.jsx and Terms.jsx).
const REFUND_SHORT = (
  <>
    Refundable for a double payment or a failed activation. <Link to="/refund">Refund policy</Link>
  </>
);

export default function Pricing() {
  const { user } = useAuth();
  const [data, setData] = useState(null);       // { plans, gst_rate, at? }
  const [stale, setStale] = useState(false);    // true when showing a saved copy because the API failed
  const [status, setStatus] = useState('loading'); // loading | ready | error

  // setState only happens in the promise callbacks, so the mount effect can call this directly.
  const fetchPlans = useCallback(() => {
    paymentAPI.plans()
      .then(({ data: d }) => {
        if (!d || !d.plans) throw new Error('bad shape');
        writeCache(d);
        setData(d); setStale(false); setStatus('ready');
      })
      .catch(() => {
        const c = readCache();
        if (c) { setData(c); setStale(true); setStatus('ready'); } else setStatus('error');
      });
  }, []);

  const load = () => { setStatus('loading'); fetchPlans(); };

  useEffect(() => { fetchPlans(); }, [fetchPlans]);

  const gstRate = Number.isFinite(data?.gst_rate) ? data.gst_rate : null;
  const rows = data ? orderedPlans(data.plans) : [];
  // The API has no `free` block today, so these fall back to facts.js. If /payments/plans ever sends
  // one ({ tests }) it wins, and the constants stop being a second source of truth.
  const freeTests = Number.isFinite(data?.free?.tests) ? data.free.tests : FREE_TESTS;
  const tutorPlan = firstTutorPlan(data?.plans);   // the cheapest plan with tutor:true, named from the API
  const withGst = (price) => Math.round(price * (1 + gstRate));

  // Billing is part of the web app and of the Android app (routes.jsx), so the same link works in
  // both. Signed-out visitors sign in first and are brought back to Billing.
  const buyTo = user ? '/billing' : `/login?next=${encodeURIComponent('/billing')}`;

  return (
    <LegalPage
      title="Pricing"
      updated={false}
      wide
      lead="Every account starts free. Paid packages add more tests and unlock Medium, Hard and Adaptive papers."
    >
      {!PAYMENTS_LIVE && !IS_NATIVE && <div className="lg-note" role="status">Purchases open soon. You can see what each package includes below.</div>}

      <section className="lg-sec" aria-labelledby="pk-h">
        <h2 id="pk-h">Packages</h2>

        {status === 'loading' && <div role="status" aria-busy="true" aria-label="Loading prices"><div className="lg-skel" /><div className="lg-skel" /><div className="lg-skel" /></div>}

        {status === 'error' && (
          <div className="lg-note bad" role="alert">
            We could not load the current prices. Check your connection and try again.
            <div className="lg-actions"><button type="button" className="lg-btn alt" onClick={load}>Try again</button></div>
          </div>
        )}

        {status === 'ready' && stale && (
          <div className="lg-note warn" role="status">
            We could not reach the server, so these are the prices as last loaded{formatStamp(data.at) ? ` on ${formatStamp(data.at)}` : ''}. They may have changed.
            <div className="lg-actions"><button type="button" className="lg-btn alt" onClick={load}>Refresh prices</button></div>
          </div>
        )}

        {(status === 'ready' || status === 'error') && (
          <div className="lg-tablewrap">
            <table className="lg-table">
              <thead>
                <tr><th scope="col">Package</th><th scope="col">Number of tests</th><th scope="col">Price</th><th scope="col">Validity</th><th scope="col">Refund conditions</th><th scope="col">What the user gets</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td className="pkg" data-label="Package">Free account</td>
                  <td data-label="Number of tests">{freeTests} on sign-up</td>
                  <td data-label="Price"><span className="lg-price">Free</span></td>
                  <td data-label="Validity">{FREE_TEST_DAYS} days from sign-up<span className="lg-sub">Free tests, referral bonus tests included, expire {FREE_TEST_DAYS} days after you sign up. {FREE_EXPIRY_NOTE}</span></td>
                  <td data-label="Refund conditions">Nothing to refund.</td>
                  <td data-label="What the user gets">AI-generated Easy mock tests with scoring and AI analysis of each test. The AI Tutor is open for the first {FREE_TEST_DAYS} days.</td>
                </tr>

                {rows.map(([id, p]) => {
                  return (
                    <tr key={id}>
                      <td className="pkg" data-label="Package">
                        {p.name}
                        {CAN_BUY && <div><Link to={buyTo} className="lg-btn lg-buy">{user ? 'Buy' : 'Sign in to buy'}</Link></div>}
                      </td>
                      <td data-label="Number of tests">{p.tests}</td>
                      <td data-label="Price">
                        <span className="lg-price">{inr(p.price)}</span>
                        {gstRate > 0
                          ? <><span className="lg-sub">ex-GST</span><span className="lg-sub">{inr(withGst(p.price))} incl. {Math.round(gstRate * 100)}% GST</span></>
                          : <span className="lg-sub">Final amount</span>}
                      </td>
                      <td data-label="Validity">{validityText(p.validity_days)}<span className="lg-sub">{VALIDITY_NOTE}</span></td>
                      <td data-label="Refund conditions">{REFUND_SHORT}</td>
                      <td data-label="What the user gets">
                        AI-generated mock tests with scoring and AI analysis of each test, {p.tests} in total. Easy, Medium, Hard and Adaptive papers while the package is active.
                        {p.tutor ? ' Includes the AI Tutor.' : ' Does not include the AI Tutor.'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="lg-sec">
        <h2>Good to know</h2>
        <ul>
          <li>A free account takes Easy papers (School Olympiad papers follow their own levels). A paid package unlocks Medium, Hard and Adaptive papers while it is active. It does not make papers error-free.</li>
          {tutorPlan && <li>The AI Tutor is included in {tutorPlan.name} and above, and for every free account during its first {FREE_TEST_DAYS} days. AI analysis and worked solutions are open to everyone.</li>}
          <li>There is no daily limit: you can take all your tests in one day if you want to.</li>
          <li>Tests from a package, your free tests and referral bonus tests all go into one balance. A test is used when its paper is generated, when you tap to start it.</li>
          <li>Free tests, referral bonus tests included, expire {FREE_TEST_DAYS} days after you sign up. Tests you buy never expire, and buying any package ends the {FREE_TEST_DAYS}-day limit on your whole balance.</li>
          <li>Every package has a fixed number of tests, so none is unlimited.</li>
          <li>Papers are generated by AI for practice. They can contain mistakes, so check important points against official sources. {B.brand} is not affiliated with any exam body.</li>
          <li>Prices are in rupees. {gstRate > 0 ? 'GST is added at checkout and the total is shown before you pay.' : 'Prices are final amounts: no additional tax is added at checkout.'}</li>
          <li>{IS_NATIVE ? '' : 'Payments are handled by Razorpay. '}See the <Link to="/refund">Refund &amp; Cancellation Policy</Link> and <Link to="/terms">Terms</Link>.</li>
        </ul>
      </section>
    </LegalPage>
  );
}
