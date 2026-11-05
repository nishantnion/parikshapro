import { useEffect, useRef } from 'react';

// What every sheet / dialog does the same way: focus in on open and back to the opener on close, Escape closes, Tab stays inside,
// and the Android hardware Back closes it instead of leaving the screen (native.js fires a cancelable `pp-android-back` first;
// preventDefault() means "handled"). onClose is read through a ref, so a parent re-render never re-runs the focus logic.
export default function useDialogBehaviour(containerRef, onClose, initialFocusRef) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    const opener = document.activeElement;
    (initialFocusRef?.current || containerRef.current)?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { close.current(); return; }
      if (e.key !== 'Tab' || !containerRef.current) return;
      const items = [...containerRef.current.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === containerRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    const onBack = (e) => { e.preventDefault(); close.current(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pp-android-back', onBack);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pp-android-back', onBack);
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, [containerRef, initialFocusRef]);
}
