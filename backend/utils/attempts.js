// In-memory attempt counters for per-ACCOUNT throttles (the express-rate-limit ones are per IP, so a botnet or IPv6 range walks around them).
// Per instance and reset by a restart: a brake on guessing, not an audit trail. Bounded: expired keys are swept and the map is capped.
const MAX_KEYS = 20000;
const attempts = (max, windowMs) => {
  const m = new Map();   // key -> { n, until }
  const live = (k) => { const e = m.get(k); if (e && e.until <= Date.now()) { m.delete(k); return null; } return e || null; };
  const sweep = () => { if (m.size < MAX_KEYS) return; const now = Date.now(); for (const [k, e] of m) if (e.until <= now) m.delete(k); if (m.size >= MAX_KEYS) m.delete(m.keys().next().value); };
  return {
    over: (k) => (live(k)?.n || 0) >= max,                                   // already spent the budget
    hit: (k) => { const e = live(k); if (e) return ++e.n; sweep(); m.set(k, { n: 1, until: Date.now() + windowMs }); return 1; }, // count one; returns the new total
    reset: (k) => { m.delete(k); },
    wait: (k) => { const e = live(k); return e ? Math.max(1, Math.ceil((e.until - Date.now()) / 1000)) : 0; }, // seconds until the window ends
  };
};
module.exports = { attempts };
