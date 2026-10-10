import { useCallback, useEffect, useState } from 'react';
import { paymentAPI } from '../api';

// GET /api/payments/plans (backend/routes/payments.js PLANS) — the same object checkout charges from, so nothing that shows
// a price can drift from what a customer is billed. Shared by Pricing and the landing page. The last good response is kept
// in localStorage so a patchy connection still shows prices (the page labels them with the date they were fetched); with no
// response and no saved copy `status` is 'error' and the page says so rather than guessing.
const CACHE_KEY = 'pp_plans_cache';

const readCache = () => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    return c && c.plans && typeof c.plans === 'object' ? c : null;
  } catch { return null; }
};
const writeCache = (data) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...data, at: Date.now() })); } catch { /* private mode */ } };

export const inr = (n) => `₹${n.toLocaleString('en-IN')}`;

// { data: { plans, gst_rate, at? } | null, stale: showing a saved copy because the API failed, status: loading | ready | error, load: retry }
export default function usePlanTable() {
  const [data, setData] = useState(null);
  const [stale, setStale] = useState(false);
  const [status, setStatus] = useState('loading');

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

  return { data, stale, status, load };
}
