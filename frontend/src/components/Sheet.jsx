import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import '../styles/sheet.css';

// A small bottom sheet for reading one thing in place (a receipt, a notification). Portalled to <body> so a scrolling shell or a
// transformed parent can never clip it, and so the print stylesheet can hide #root and print only the sheet.
// Tap the scrim, press Esc or tap the X to close; focus goes in on open and back to the opener on close.
export default function Sheet({ title, onClose, children, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus(); };
  }, [onClose]);

  return createPortal(
    <div className="pp-sheet-scrim" role="dialog" aria-modal="true" aria-label={label || title} onClick={onClose}>
      <div className="pp-sheet" ref={ref} tabIndex={-1} onClick={e => e.stopPropagation()}>
        <div className="pp-sheet-head">
          <div className="pp-sheet-title">{title}</div>
          <button type="button" className="pp-sheet-close pp-no-print" aria-label="Close" onClick={onClose}><X size={22} /></button>
        </div>
        <div className="pp-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
