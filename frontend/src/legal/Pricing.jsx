import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { paymentAPI } from '../api';
import { PAYMENTS_LIVE } from '../config';
import LegalPage from './LegalPage';
import { FREE_TESTS, FREE_DAILY_CAP, UNCAPPED_TESTS, REFUND_WINDOW_DAYS, formatDate } from './facts';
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

// Only trust a plan row that has the numbers the table needs.
const valid = (p) => p && typeof p.name === 'string' && Number.isFinite(p.price) && Number.isFinite(p.tests) && Number.isFinite(p.validity_days);

const inr = (n) => `₹${n.toLocaleString('en-IN')}`;
const validityText = (d) => (d % 365 === 0 ? `${d / 365} year${d === 365 ? '' : 's'} (${d} days)` : `${d} days`);

const REFUND_SHORT = (
  <>
    Refundable only if no test has been used and you ask within {REFUND_WINDOW_DAYS} days, or for a double payment or a failed activation. <Link to="/refund">Refund policy</Link>
  </>
);

export default function Pricing() {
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
  const rows = data ? Object.entries(data.plans).filter(([, p]) => valid(p)).sort((a, b) => a[1].price - b[1].price) : [];
  const withGst = (price) => Math.round(price * (1 + gstRate));
  const native = Capacitor.isNativePlatform();

  const banner = !PAYMENTS_LIVE
    ? 'Purchases open soon. You can see what each package includes below.'
    : native ? 'Packages are bought on the ParikshaPro website, not inside the Android app.' : null;

  return (
    <LegalPage
      title="Pricing"
      updated={false}
      wide
      lead="Every account starts free. Paid packages add more tests and a higher daily limit."
    >
      {banner && <div className="lg-note" role="status">{banner}</div>}

      <section className="lg-sec" aria-labelledby="pk-h">
        <h2 id="pk-h">Packages</h2>

        {status === 'loading' && <div aria-busy="true" aria-label="Loading prices"><div className="lg-skel" /><div className="lg-skel" /><div className="lg-skel" /></div>}

        {status === 'error' && (
          <div className="lg-note bad" role="alert">
            We could not load the current prices. Check your connection and try again.
            <div className="lg-actions"><button type="button" className="lg-btn alt" onClick={load}>Try again</button></div>
          </div>
        )}

        {status === 'ready' && stale && (
          <div className="lg-note warn" role="status">
            We could not reach the server, so these are the prices as last loaded{data.at ? ` on ${formatDate(new Date(data.at).toISOString().slice(0, 10))}` : ''}. They may have changed.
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
                  <td data-label="Number of tests">{FREE_TESTS} on sign-up</td>
                  <td data-label="Price"><span className="lg-price">Free</span></td>
                  <td data-label="Validity">No fixed end date</td>
                  <td data-label="Refund conditions">Nothing to refund.</td>
                  <td data-label="What the user gets">AI-generated mock tests with scoring and AI analysis of each test. Up to {FREE_DAILY_CAP} paper a day.</td>
                </tr>

                {rows.map(([id, p]) => {
                  const uncapped = p.tests >= UNCAPPED_TESTS;
                  const cap = Number.isFinite(p.daily_cap) ? p.daily_cap : null;
                  return (
                    <tr key={id}>
                      <td className="pkg" data-label="Package">
                        {p.name}
                        {PAYMENTS_LIVE && !native && <div><Link to="/billing" className="lg-btn lg-buy">Buy</Link></div>}
                      </td>
                      <td data-label="Number of tests">
                        {uncapped ? (cap ? `Up to ${cap} a day` : 'No fixed total') : p.tests}
                      </td>
                      <td data-label="Price">
                        <span className="lg-price">{inr(p.price)}</span> <span className="lg-sub">ex-GST</span>
                        {gstRate !== null && <span className="lg-sub">{inr(withGst(p.price))} incl. {Math.round(gstRate * 100)}% GST</span>}
                      </td>
                      <td data-label="Validity">{validityText(p.validity_days)}</td>
                      <td data-label="Refund conditions">{REFUND_SHORT}</td>
                      <td data-label="What the user gets">
                        AI-generated mock tests with scoring and AI analysis of each test{uncapped ? '' : `, ${p.tests} in total`}.
                        {cap ? ` Up to ${cap} papers a day while the package is active.` : ''}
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
          <li>Paid packages use the same features as a free account: they add more tests and a higher daily limit. They do not make papers error-free.</li>
          <li>A daily limit applies to every account, so no package is unlimited.</li>
          <li>Papers are generated by AI for practice. They can contain mistakes, so check important points against official sources. {B.brand} is not affiliated with any exam body.</li>
          <li>Prices are in rupees. GST is added at checkout and the total is shown before you pay.</li>
          <li>Payments are handled by Razorpay. See the <Link to="/refund">Refund &amp; Cancellation Policy</Link> and <Link to="/terms">Terms</Link>.</li>
        </ul>
      </section>
    </LegalPage>
  );
}
