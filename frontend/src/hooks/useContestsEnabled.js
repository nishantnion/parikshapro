import { useState, useEffect } from 'react';
import { contestAPI } from '../api';

// Whether contests are switched on (GET /contests answers contests_enabled). One request per page load, shared by every caller.
// Unknown, or a failed request, counts as off: a menu entry must never point at a feature that is not running.
let pending = null;
const probe = () => (pending ||= contestAPI.list().then(r => r.data?.contests_enabled === true).catch(() => { pending = null; return false; }));

export default function useContestsEnabled() {
  const [on, setOn] = useState(false);
  useEffect(() => { let live = true; probe().then(v => { if (live) setOn(v); }); return () => { live = false; }; }, []);
  return on;
}
