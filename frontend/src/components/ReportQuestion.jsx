import { useState } from 'react';
import { Flag, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { examAPI } from '../api';

// "Report this question" for a bank (olympiad) paper, on the Results review list.
// POST /exams/attempts/:id/flag { bank_id, reason, note } is the only call. Reasons are the
// backend validator's isIn list, nothing else; the labels are ours.
const REASONS = [
  { id: 'wrong_answer', label: 'The marked answer is wrong' },
  { id: 'ambiguous', label: 'More than one answer could be right' },
  { id: 'typo', label: 'A typo or unclear wording' },
  { id: 'off_syllabus', label: 'Not in the syllabus for this class' },
  { id: 'other', label: 'Something else' },
];
const NOTE_MAX = 500;

// done: this question has been reported (now, or earlier — the server answers 409 for that).
export default function ReportQuestion({ attemptId, bankId, done, onDone }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  if (done) {
    return <div className="rs-report-done"><Check size={16} aria-hidden="true" /> Reported. Thank you.</div>;
  }
  if (!open) {
    return (
      <button type="button" className="rs-report-btn" onClick={() => setOpen(true)}>
        <Flag size={16} aria-hidden="true" /> Report this question
      </button>
    );
  }

  const send = async () => {
    if (!reason || sending) return;
    setSending(true);
    try {
      await examAPI.flag(attemptId, { bank_id: bankId, reason, ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success('Thanks. We will review this question.');
      onDone(bankId);
    } catch (err) {
      const code = err.response?.status;
      const data = err.response?.data || {};
      if (code === 409) { toast('You have already reported this question.'); onDone(bankId); }
      else if (code === 429 && data.reason === 'flag_cap') toast.error(data.error || 'You can report at most 3 questions from one test.');
      else if (code === 403) toast.error('You can report a question after the test is submitted.');
      else if (!err.response) toast.error('No connection. Try again when you are online.');
      else toast.error(data.error || 'Could not send your report. Try again.');
    }
    setSending(false);
  };

  return (
    <div className="rs-report" role="group" aria-label="Report this question">
      <div className="rs-report-title">What is wrong with this question?</div>
      {REASONS.map(r => (
        <label key={r.id} className="rs-report-opt">
          <input type="radio" name={`reason-${bankId}`} value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
          <span>{r.label}</span>
        </label>
      ))}
      <label className="rs-report-note">
        <span>Add a note (optional)</span>
        <textarea rows={3} maxLength={NOTE_MAX} value={note} onChange={e => setNote(e.target.value)} />
        <span className="rs-report-count">{note.length}/{NOTE_MAX}</span>
      </label>
      <div className="rs-report-actions">
        <button type="button" className="rs-report-send" disabled={!reason || sending} onClick={send}>{sending ? 'Sending…' : 'Send report'}</button>
        <button type="button" className="rs-report-cancel" disabled={sending} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
