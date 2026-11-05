import { useRef } from 'react';
import useDialogBehaviour from '../hooks/useDialogBehaviour';
import { createPortal } from 'react-dom';
import '../styles/sheet.css';

// The log-out confirmation: a centred stop, not a sheet you flick away, because logging out of a phone app is rarely meant.
// Used through hooks/useLogoutConfirm.jsx so Profile (phone) and the sidebar (laptop) ask the same question.
export default function LogoutDialog({ busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const boxRef = useRef(null);
  useDialogBehaviour(boxRef, onCancel, cancelRef);   // the safe choice has focus, so Enter never logs anyone out by accident

  return createPortal(
    <div className="pp-dialog-scrim" onClick={onCancel}>
      <div className="pp-dialog" ref={boxRef} role="alertdialog" aria-modal="true" aria-labelledby="lo-title" aria-describedby="lo-body" onClick={e => e.stopPropagation()}>
        <div className="pp-dialog-title" id="lo-title">Log out of RankDesk?</div>
        <p className="pp-dialog-body" id="lo-body">You will need your email and password, or Google, to log in again.</p>
        <div className="pp-dialog-actions">
          <button type="button" className="pp-btn pp-btn-ghost" ref={cancelRef} disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="pp-btn pp-btn-danger" disabled={busy} onClick={onConfirm}>{busy ? 'Logging out…' : 'Log out'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
