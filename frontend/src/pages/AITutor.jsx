import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { tutorAPI } from '../api';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import MathText from '../components/MathText';
import usePlans from '../hooks/usePlans';
import { BILLING_VISIBLE } from '../config';
import { tutorAllowed, firstTutorPlan } from '../legal/facts';

// ── AI TUTOR ──────────────────────────────────────────────────────────────────
export default function AITutor() {
  const { user } = useAuth();
  const [messages, setMessages] = useState([{ role: 'assistant', content: `Namaste! 🙏 I'm your AI Tutor. Ask me anything about ${user?.target_exams?.[0]?.toUpperCase() || 'your exam'} — concepts, problems, strategy, doubt-clearing!` }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');   // why the last send failed; '' = fine. A failed message stays in the thread with a Retry.
  const listRef = useRef(null);
  // Whether the tutor is on comes from the plan table's `tutor` flag (usePlans), never from a list of plan ids here. The server is the authority:
  // a 403 plan_required on send also switches the card on (plans not loaded yet, or the plan changed under us).
  const plans = usePlans();
  const [denied, setDenied] = useState(false);

  // Scroll the message list itself. scrollIntoView on a bottom marker also scrolls every ancestor, which is what shoved the
  // header under the top bar on a phone.
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, loading, failure]);

  const QUICK = ["Explain Newton's third law", "How to solve quadratic equations?", "Difference between NDA and CDS?", "Tips for reading comprehension?", "Explain photosynthesis", "How to crack UPSC in 1 year?"];

  // `text` is sent as a new message, or (retry) the failed message already in the thread is sent again. Nothing the student
  // typed is thrown away on failure: the message stays, and the input gets its text back if they have not typed something new.
  const send = async (retryMsg) => {
    const text = (retryMsg ? retryMsg.content : input).trim();
    if (!text || loading) return;
    const userMsg = retryMsg ? { role: 'user', content: retryMsg.content } : { role: 'user', content: text };
    const base = messages.filter(m => !m.failed);   // a failed message is never part of the history sent to the model
    const history = [...base.slice(-8), userMsg];
    setMessages([...base, userMsg]);
    setInput(cur => (retryMsg && cur.trim() !== text ? cur : ''));
    setFailure(''); setLoading(true);
    try {
      const r = await tutorAPI.chat(history);
      setMessages(m => [...m, { role: 'assistant', content: r.data.reply }]);
    } catch (err) {
      if (err.response?.status === 403 && err.response?.data?.reason === 'plan_required') { setDenied(true); setLoading(false); return; }
      setMessages(m => m.map(x => x === userMsg ? { ...x, failed: true } : x));
      setInput(cur => cur || text);
      setFailure(err.response?.data?.error || (err.response ? "Sorry, I'm having trouble. Please try again." : 'Could not reach the tutor. Check your connection and try again.'));
    }
    setLoading(false);
  };

  const status = loading ? ['badge-gold', 'Thinking…'] : failure ? ['badge-red', 'Unavailable'] : ['badge-green', 'Ready'];

  if (denied || !tutorAllowed(user, plans)) {
    const p = firstTutorPlan(plans);
    return (
      <div className="tutor">
        <div className="tutor-head">
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🤖</div>
          <div><div className="bold">AI Tutor</div><div className="text-muted text-xs">Powered by ParikshaPro AI</div></div>
        </div>
        <div className="card" style={{ margin: 24 }} role="status">
          <div className="bold mb-8">The AI Tutor is not part of your current plan</div>
          <div className="text-sm text-muted mb-12">{p ? `It is included in ${p.name} and above.` : 'It is included in a higher plan.'} Your tests, analysis and solutions work as before.</div>
          {BILLING_VISIBLE && <Link to="/billing" className="btn btn-primary btn-sm">See plans</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="tutor">
      <div className="tutor-head">
        <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🤖</div>
        <div><div className="bold">AI Tutor</div><div className="text-muted text-xs">Powered by ParikshaPro AI</div></div>
        <span className={`badge ${status[0]}`} style={{ marginLeft: 'auto' }} role="status">● {status[1]}</span>
      </div>

      {messages.length <= 1 && (
        <div style={{ padding: '12px 24px' }}>
          <div className="text-muted text-sm mb-8">Quick questions:</div>
          <div className="flex gap-8 wrap">{QUICK.map(q => <button key={q} className="btn btn-secondary btn-sm" onClick={() => setInput(q)}>{q}</button>)}</div>
        </div>
      )}

      <div ref={listRef} className="tutor-list">
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
            {m.role === 'assistant' && <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0, marginRight: 8, alignSelf: 'flex-start' }}>🤖</div>}
            <div style={{ maxWidth: '75%', ...(m.failed ? { outline: '2px solid var(--bad)' } : null), padding: '12px 16px', borderRadius: m.role === 'user' ? '12px 12px 4px 12px' : '12px 12px 12px 4px', background: m.role === 'user' ? 'var(--accent)' : 'var(--surface)', border: m.role === 'user' ? 'none' : '1px solid var(--border)', color: m.role === 'user' ? '#000' : 'var(--text)', fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
              {m.role === 'assistant' ? <MathText>{m.content}</MathText> : m.content}
            </div>
          </div>
        ))}
        {failure && !loading && (
          <div role="alert" style={{ alignSelf: 'flex-end', maxWidth: '85%', textAlign: 'right' }}>
            <div className="text-sm" style={{ color: 'var(--bad-ink)', marginBottom: 6 }}>{failure}</div>
            <button className="btn btn-secondary btn-sm" onClick={() => send(messages.filter(m => m.failed).pop())}>Retry</button>
          </div>
        )}
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>🤖</div>
            <div style={{ display: 'flex', gap: 4, padding: '12px 16px', background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)' }}>
              {[0, 1, 2].map(i => <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--muted)', animation: `bounce ${0.6 + i * 0.2}s ease infinite alternate` }} />)}
            </div>
          </div>
        )}
      </div>

      <div className="tutor-input">
        <input className="input" style={{ flex: 1 }} placeholder="Ask anything..." maxLength={4000} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && !e.shiftKey && send()} aria-label="Your question" />
        <button className="btn btn-primary" onClick={() => send()} disabled={loading || !input.trim()}>Send <Send size={14} /></button>
      </div>
    </div>
  );
}
