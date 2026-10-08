import { useEffect, useState } from 'react';
import { paymentAPI } from '../api';

// GET /payments/plans, fetched once per page load and shared: the plan table is the source of every price and feature flag
// (tutor), so screens that only need a flag (AI Tutor, the sidebar) read it here instead of keeping their own list.
// null until it arrives, or when the request failed: callers treat "unknown" as "let the server decide".
let cache = null, inflight = null;
const load = () => inflight || (inflight = paymentAPI.plans().then(({ data }) => (cache = data?.plans || null)).catch(() => null).finally(() => { inflight = null; }));

export default function usePlans() {
  const [plans, setPlans] = useState(cache);
  useEffect(() => { if (!cache) load().then(p => { if (p) setPlans(p); }); }, []);
  return plans;
}
