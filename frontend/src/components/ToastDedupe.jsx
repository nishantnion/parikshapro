import { useLayoutEffect, useRef } from 'react';
import { toast, useToasterStore } from 'react-hot-toast';

// The same message never shows twice within WINDOW ms, whoever raised it (toast(), .success(), .error()): a button tapped five times
// used to stack five identical toasts. Done at the store, not by wrapping the 30 call sites, so a new caller gets it for free.
// The newer duplicate is removed before paint (layout effect), so it never flashes. Loading toasts are left alone (they carry an id and are dismissed by their owner).
const WINDOW = 2000;

export default function ToastDedupe() {
  const { toasts } = useToasterStore();
  const seen = useRef(new Map());   // message -> createdAt of the toast that was allowed to show

  useLayoutEffect(() => {
    const now = Date.now();
    for (const [m, at] of seen.current) if (now - at > WINDOW * 3) seen.current.delete(m);
    for (const t of [...toasts].sort((a, b) => a.createdAt - b.createdAt)) {
      if (typeof t.message !== 'string' || t.type === 'loading' || t.dismissed) continue;
      const key = `${t.type}|${t.message}`;
      const first = seen.current.get(key);
      if (first === undefined || t.createdAt - first > WINDOW) seen.current.set(key, t.createdAt);
      else if (t.createdAt !== first) toast.remove(t.id);
    }
  }, [toasts]);

  return null;
}
