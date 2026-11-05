import { useLayoutEffect, useRef } from 'react';
import { toast, useToasterStore } from 'react-hot-toast';
import { duplicateIds } from '../lib/toastDedupe';

// The same message never shows twice within 2s, whoever raised it (toast(), .success(), .error()): a button tapped five times used to stack
// five identical toasts. Done at the store, not by wrapping the 30 call sites. The rules live in lib/toastDedupe.js. The newer duplicate is
// removed before paint (layout effect), so it never flashes.
export default function ToastDedupe() {
  const { toasts } = useToasterStore();
  const seen = useRef(new Map());

  useLayoutEffect(() => { duplicateIds(toasts, seen.current).forEach(id => toast.remove(id)); }, [toasts]);

  return null;
}
