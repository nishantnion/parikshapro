import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { examAPI } from '../api';
import toast from 'react-hot-toast';
import { MULTI_LANGUAGE } from '../config';
import { EXAM_ICONS, EXAM_COLORS, TEST_MODE_CAP, openExamState } from './shared';

// ── SCHEDULE EXAM ──────────────────────────────────────────────────────────────
export default function ScheduleExam() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [catLoading, setCatLoading] = useState(true);
  const [catError, setCatError] = useState(false);
  const [config, setConfig] = useState({ examId: 'jee', difficulty: 'Medium', numQ: 0, lang: 'en', scheduleNow: true, scheduledAt: '' });
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setConfig(c => ({ ...c, [k]: v }));

  // Kept free of any synchronous setState so the mount effect below can call it
  // directly — the retry button resets catLoading/catError itself first.
  const fetchCategories = () => examAPI.categories().then(r => { setCategories(r.data.categories); setCatLoading(false); })
    .catch(() => { setCatError(true); setCatLoading(false); toast.error('Could not load exam list. Please retry.'); });

  useEffect(() => { fetchCategories(); }, []);

  const retryCategories = () => { setCatLoading(true); setCatError(false); fetchCategories(); };

  const exam = categories.find(e => e.id === config.examId);
  const totalQ = exam?.total_questions || 75;

  const handleStart = async () => {
    if ((user?.tests_remaining || 0) <= 0) { toast.error('No tests remaining. Please upgrade.'); return; }
    setLoading(true);
    const toastId = toast.loading('Generating your exam with AI...');
    try {
      const schedRes = await examAPI.schedule({
        exam_category_id: config.examId,
        difficulty: config.difficulty,
        num_questions: config.numQ || totalQ,
        language: config.lang,
        scheduled_at: new Date().toISOString(),
      });
      const scheduledId = schedRes.data.scheduled_exam.id;
      const startRes = await examAPI.start(scheduledId);
      await refreshUser();
      navigate('/exam', { state: openExamState(startRes.data) });
    } catch (err) {
      const msg = err.response?.data?.error;
      if (err.response?.status === 403) toast.error('No tests remaining. Please buy a plan to continue.');
      else toast.error(msg || 'Failed to generate exam. Please try again.');
    }
    toast.dismiss(toastId);
    setLoading(false);
  };

  const handleSchedule = async () => {
    if (!config.scheduledAt) { toast.error('Pick a date and time'); return; }
    try {
      await examAPI.schedule({
        exam_category_id: config.examId,
        difficulty: config.difficulty,
        num_questions: config.numQ || totalQ,
        language: config.lang,
        scheduled_at: new Date(config.scheduledAt).toISOString(),
      });
      toast.success('📅 Exam scheduled! Reminder will be sent 30 mins before.');
      navigate('/dashboard');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not schedule exam. Please try again.'); }
  };

  if (loading) return (
    <div className="loading-center" style={{ height: '100vh' }}>
      <div className="spinner" style={{ width: 60, height: 60 }} />
      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>AI GENERATING YOUR EXAM</div>
      <div className="text-muted">ParikshaPro AI is creating unique questions for {exam?.name}...</div>
    </div>
  );

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">SCHEDULE EXAM</div><div className="page-sub">AI generates a unique paper every time • Never repeats</div></div>

      {/* Exam selector */}
      <div className="card mb-16">
        <div className="bold mb-16">📚 Choose Exam</div>
        {catLoading ? (
          <div className="loading-center" style={{ padding: 24, minHeight: 0 }}><div className="spinner" /></div>
        ) : categories.length === 0 ? (
          <div className="text-center" style={{ padding: '24px 0' }}>
            <div className="text-muted mb-12">{catError ? 'Could not load exams. Check your connection and try again.' : 'No exams available right now.'}</div>
            <button className="btn btn-secondary btn-sm" onClick={retryCategories}>🔄 Retry</button>
          </div>
        ) : (
          <div className="grid-auto">
            {categories.map(e => {
              const color = EXAM_COLORS[e.id] || '#7070a0';
              return (
                <div key={e.id} className="card card-sm card-hover" style={{ border: config.examId === e.id ? `2px solid ${color}` : '1px solid var(--border)', background: config.examId === e.id ? `${color}10` : 'var(--surface2)' }} onClick={() => set('examId', e.id)}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>{EXAM_ICONS[e.id] || '📝'}</div>
                  <div className="bold text-sm">{e.name}</div>
                  <div className="text-muted text-xs mt-4">{e.total_questions}Q • {e.duration_minutes}min</div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Config */}
      <div className="card mb-16">
        <div className="bold mb-16">⚙️ Configure</div>
        <div className="grid-3">
          <div className="form-group">
            <label className="label">Difficulty</label>
            <select className="input select" value={config.difficulty} onChange={e => set('difficulty', e.target.value)}>
              {['Easy', 'Medium', 'Hard', 'AI-Based'].map(d => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="label">Questions</label>
            <select className="input select" value={config.numQ} onChange={e => set('numQ', parseInt(e.target.value))}>
              <option value={0}>Full Paper ({totalQ}Q) — capped at {TEST_MODE_CAP}Q for now</option>
              <option value={15} disabled={TEST_MODE_CAP !== 15}>Mini (15Q){TEST_MODE_CAP !== 15 ? ' — unavailable right now' : ''}</option>
              <option value={30} disabled={TEST_MODE_CAP !== 30}>Half (30Q){TEST_MODE_CAP !== 30 ? ' — unavailable right now' : ''}</option>
            </select>
          </div>
          {MULTI_LANGUAGE && (
            <div className="form-group">
              <label className="label">Language</label>
              <select className="input select" value={config.lang} onChange={e => set('lang', e.target.value)}>
                <option value="en">English</option>
                <option value="hi">Hindi + English</option>
              </select>
            </div>
          )}
        </div>
        <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--muted)' }}>
          📋 {exam?.name} • {TEST_MODE_CAP}Q will be generated (capped while test mode is on) • {exam?.duration_minutes}min • +{exam?.marking_scheme?.correct}/‑{Math.abs(exam?.marking_scheme?.wrong || 0)} marking
        </div>
      </div>

      {/* When */}
      <div className="card mb-16">
        <div className="bold mb-16">📅 When?</div>
        <div className="tabs">
          <button className={`tab ${config.scheduleNow ? 'active' : ''}`} onClick={() => set('scheduleNow', true)}>▶ Start Now</button>
          <button className={`tab ${!config.scheduleNow ? 'active' : ''}`} onClick={() => set('scheduleNow', false)}>📅 Schedule Later</button>
        </div>
        {!config.scheduleNow && (
          <div className="form-group">
            <label className="label">Pick Date & Time</label>
            <input className="input" type="datetime-local" value={config.scheduledAt} onChange={e => set('scheduledAt', e.target.value)} min={new Date().toISOString().slice(0, 16)} />
          </div>
        )}
        <div className="flex gap-12">
          {config.scheduleNow ? (
            <button className="btn btn-primary btn-lg" onClick={handleStart} disabled={(user?.tests_remaining || 0) <= 0}>
              🚀 Generate & Start ({user?.tests_remaining || 0} tests left)
            </button>
          ) : (
            <button className="btn btn-primary" onClick={handleSchedule}>📅 Schedule Exam</button>
          )}
          {(user?.tests_remaining || 0) <= 0 && (
            <button className="btn btn-secondary" onClick={() => navigate('/billing')}>Buy Tests →</button>
          )}
        </div>
      </div>
    </div>
  );
}
