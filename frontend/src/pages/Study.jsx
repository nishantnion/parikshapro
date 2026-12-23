import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { studyAPI } from '../api';
import toast from 'react-hot-toast';
import { examLabel } from './shared';
import ExamSelect from '../components/ExamSelect';
import { useCatalogue } from '../lib/catalogue';
import MathText from '../components/MathText';
import { useAuth } from '../hooks/useAuth';

// ── STUDY NOTES ───────────────────────────────────────────────────────────────
export default function Study() {
  const { user } = useAuth();
  useCatalogue();   // so saved-note labels update when the catalogue arrives
  // /study?exam=jee&topic=Rotational%20Motion prefills the form (the roadmap uses
  // this). It only fills the fields; generating notes is still the student's tap.
  const [params] = useSearchParams();
  const [topic, setTopic] = useState(() => (params.get('topic') || '').slice(0, 200));
  const [examId, setExamId] = useState(() => (/^[a-z0-9_]{1,30}$/.test(params.get('exam') || '') ? params.get('exam') : 'jee'));
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState(null);
  const [savedNotes, setSavedNotes] = useState([]);
  const [openingNoteId, setOpeningNoteId] = useState(null);

  // Quick topics exist for the original exams only. Any other exam has none, and no list is invented for it.
  const QUICK = { jee: ["Newton's Laws", "Organic Chemistry", "Integration", "Thermodynamics", "Electrostatics"], neet: ["Cell Division", "Human Digestive System", "Genetics", "Plant Physiology", "Biomolecules"], upsc: ["Indian Constitution", "Mughal Empire", "Climate of India", "Indian Economy", "Environment"], ibps: ["Time & Work", "Data Interpretation", "Blood Relations", "English Grammar", "Probability"], ssc: ["Reasoning Analogies", "SI & CI", "General Science", "History of India", "Grammar"], gate: ["Data Structures", "Algorithms", "Operating Systems", "Computer Networks", "DBMS"] };

  useEffect(() => { studyAPI.notes({ limit: 10 }).then(r => setSavedNotes(r.data.notes)).catch(() => {}); }, []);

  const generate = async () => {
    if (!topic.trim()) { toast.error('Enter a topic'); return; }
    setLoading(true);
    try {
      const r = await studyAPI.aiNote({ topic, exam_category_id: examId, language: 'en' });
      setNote(r.data.note);
      // Home's "Last: <topic>" line under Study notes. Local to this phone, and a
      // failed write (private mode) must never break generating a note.
      try { localStorage.setItem('pp_last_note_v1', JSON.stringify({ topic: topic.trim().slice(0, 120), exam: examId, uid: user?.id, at: Date.now() })); } catch { /* storage unavailable */ }
      toast.success('Notes generated');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not generate notes. Please try again.'); }
    setLoading(false);
  };

  // The list endpoint excludes `content` to stay light — fetch the full note on demand.
  const openNote = async (id) => {
    setOpeningNoteId(id);
    try {
      const r = await studyAPI.note(id);
      setNote(r.data.note);
    } catch { toast.error('Could not open this note. Please try again.'); }
    setOpeningNoteId(null);
  };

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">📚 AI STUDY NOTES</div><div className="page-sub">Instant AI-generated notes on any topic</div></div>

      <div className="card mb-16">
        <div className="bold mb-16">🤖 Generate Notes</div>
        <div className="grid-2 mb-16">
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="label">Exam</label>
            <ExamSelect className="input select" value={examId} onChange={id => { setExamId(id); setTopic(''); }} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="label">Topic</label>
            <input className="input" placeholder="e.g. Newton's Laws" value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === 'Enter' && generate()} />
          </div>
        </div>
        <div className="flex gap-8 wrap mb-16">
          {(QUICK[examId] || []).map(t => <button key={t} className="btn btn-secondary btn-sm" onClick={() => setTopic(t)}>{t}</button>)}
        </div>
        <button className="btn btn-primary" onClick={generate} disabled={loading || !topic}>
          {loading ? '⏳ Generating...' : '📖 Generate Notes'}
        </button>
      </div>

      {loading && <div className="loading-center"><div className="spinner" /><div className="text-muted">AI creating your notes...</div></div>}

      {savedNotes.length > 0 && !loading && (
        <div className="card mb-16">
          <div className="bold mb-12">🗂 Recent Notes</div>
          {savedNotes.map(n => (
            <div key={n.id} className="flex-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <div className="bold text-sm">{n.topic}</div>
                <div className="text-muted text-xs mt-4">{n.exam_category_id ? examLabel(n.exam_category_id) : 'General'} • {new Date(n.created_at).toLocaleDateString('en-IN')}</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => openNote(n.id)} disabled={openingNoteId === n.id}>
                {openingNoteId === n.id ? '⏳' : 'Open'}
              </button>
            </div>
          ))}
        </div>
      )}

      {note && !loading && (
        <div>
          <div className="card mb-16" style={{ borderColor: 'var(--accent)' }}>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)', marginBottom: 8 }}><MathText>{note.content?.title || note.topic}</MathText></div>
            <div className="text-muted" style={{ lineHeight: 1.7 }}><MathText>{note.content?.summary}</MathText></div>
          </div>
          {note.content?.key_concepts?.length > 0 && (
            <div className="card mb-16">
              <div className="bold mb-12">💡 Key Concepts</div>
              {note.content.key_concepts.map((c, i) => (
                <div key={i} style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 14px', marginBottom: 8 }}>
                  <div className="bold text-sm text-accent"><MathText>{c.term}</MathText></div>
                  <div className="text-muted text-sm mt-4"><MathText>{c.definition}</MathText></div>
                </div>
              ))}
            </div>
          )}
          {note.content?.important_formulas?.length > 0 && (
            <div className="card mb-16">
              <div className="bold mb-12">📐 Formulas</div>
              {note.content.important_formulas.map((f, i) => <div key={i} className="font-mono" style={{ background: 'var(--surface2)', padding: '8px 12px', borderRadius: 6, marginBottom: 6, fontSize: 14, overflowX: 'auto' }}><MathText formula>{f}</MathText></div>)}
            </div>
          )}
          <div className="grid-2">
            {note.content?.exam_tips?.length > 0 && <div className="card"><div className="bold mb-12">🎯 Exam Tips</div>{note.content.exam_tips.map((t, i) => <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 14 }}>→ <MathText>{t}</MathText></div>)}</div>}
            {note.content?.practice_questions?.length > 0 && <div className="card"><div className="bold mb-12">✍️ Practice</div>{note.content.practice_questions.map((q, i) => <div key={i} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}><div className="bold text-sm">Q: <MathText>{q.q}</MathText></div><div className="text-muted text-sm mt-4">A: <MathText>{q.a}</MathText></div></div>)}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
