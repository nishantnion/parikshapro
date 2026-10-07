import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { tutorAPI } from '../api';
import { Send } from 'lucide-react';
import MathText from '../components/MathText';

// ── AI TUTOR ──────────────────────────────────────────────────────────────────
export default function AITutor() {
  const { user } = useAuth();
  const [messages, setMessages] = useState([{ role: 'assistant', content: `Namaste! 🙏 I'm your AI Tutor. Ask me anything about ${user?.target_exams?.[0]?.toUpperCase() || 'your exam'} — concepts, problems, strategy, doubt-clearing!` }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const QUICK = ["Explain Newton's third law", "How to solve quadratic equations?", "Difference between NDA and CDS?", "Tips for reading comprehension?", "Explain photosynthesis", "How to crack UPSC in 1 year?"];

  const send = async () => {
    if (!input.trim() || loading) return;
    const userMsg = { role: 'user', content: input };
    setMessages(m => [...m, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const history = [...messages.slice(-8), userMsg];
      const r = await tutorAPI.chat(history);
      setMessages(m => [...m, { role: 'assistant', content: r.data.reply }]);
    } catch (err) {
      // Drop the failed user message so it is not re-sent (and re-rejected) with every later turn, and say why.
      setMessages(m => [...m.filter(x => x !== userMsg), { role: 'assistant', content: err.response?.data?.error || "Sorry, I'm having trouble. Please try again." }]);
    }
    setLoading(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 0px)' }}>
      <div style={{ padding: '16px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🤖</div>
        <div><div className="bold">AI Tutor</div><div className="text-muted text-xs">Powered by ParikshaPro AI • Always online</div></div>
        <span className="badge badge-green" style={{ marginLeft: 'auto' }}>● Online</span>
      </div>

      {messages.length <= 1 && (
        <div style={{ padding: '12px 24px' }}>
          <div className="text-muted text-sm mb-8">Quick questions:</div>
          <div className="flex gap-8 wrap">{QUICK.map(q => <button key={q} className="btn btn-secondary btn-sm" onClick={() => setInput(q)}>{q}</button>)}</div>
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
            {m.role === 'assistant' && <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0, marginRight: 8, alignSelf: 'flex-start' }}>🤖</div>}
            <div style={{ maxWidth: '75%', padding: '12px 16px', borderRadius: m.role === 'user' ? '12px 12px 4px 12px' : '12px 12px 12px 4px', background: m.role === 'user' ? 'var(--accent)' : 'var(--surface)', border: m.role === 'user' ? 'none' : '1px solid var(--border)', color: m.role === 'user' ? '#000' : 'var(--text)', fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
              {m.role === 'assistant' ? <MathText>{m.content}</MathText> : m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>🤖</div>
            <div style={{ display: 'flex', gap: 4, padding: '12px 16px', background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)' }}>
              {[0, 1, 2].map(i => <div key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--muted)', animation: `bounce ${0.6 + i * 0.2}s ease infinite alternate` }} />)}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div style={{ padding: '16px 24px', borderTop: '1px solid var(--border)', display: 'flex', gap: 10 }}>
        <input className="input" style={{ flex: 1 }} placeholder="Ask anything..." maxLength={4000} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && !e.shiftKey && send()} />
        <button className="btn btn-primary" onClick={send} disabled={loading || !input.trim()}>Send <Send size={14} /></button>
      </div>
    </div>
  );
}
