import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { userAPI } from '../api';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ChevronRight, Sparkles, Trophy } from 'lucide-react';
import useRankSummary from '../hooks/useRankSummary';
import { examLabel } from './shared';
import { useCatalogue } from '../lib/catalogue';
import '../styles/screens-analysis.css';
import { Milestone } from 'lucide-react';
import '../styles/screens-rankings.css';

// Performance. Spec: docs/design-system-v2.md §12.
//
// One thing the mockup asks for is not here, on purpose. It shows a "Weak
// areas" list with per-topic percentages (Electrostatics 54%, ...). /user/stats
// returns percentage, exam_category_id and submitted_at — there is no topic
// breakdown in it, and the attempt rows it reads exclude `answers`, which is
// where `topic` actually lives. Computing it would mean a request per attempt.
//
// So this screen shows per-EXAM accuracy, which is real, and points at the
// per-test AI analysis for topics, which is also real. Inventing a topic
// percentage on the screen a student uses to decide what to revise would be
// the worst place in the product to be wrong.

const ring = (pct) => {
  const r = 26, c = 2 * Math.PI * r;
  return { r, c, offset: c - (Math.max(0, Math.min(100, pct)) / 100) * c };
};

function Skeleton() {
  return (
    <div className="an-body">
      {[0, 1, 2].map(i => <div key={i} className="an-skel" style={{ height: i === 0 ? 108 : 160 }} />)}
    </div>
  );
}

export default function Analysis() {
  const navigate = useNavigate();
  useCatalogue();
  const [stats, setStats] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | error
  const ranks = useRankSummary();

  const load = () => {
    setState('loading');
    userAPI.stats()
      .then(r => { setStats(r.data); setState('ready'); })
      .catch(() => setState('error'));
  };
  useEffect(load, []);

  if (state === 'loading') {
    return (
      <div className="an">
        <header className="an-header"><h1>Performance</h1></header>
        <Skeleton />
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="an">
        <header className="an-header"><h1>Performance</h1></header>
        <div className="an-body">
          <div className="an-state">
            <div className="an-state-title">Couldn&apos;t load your performance</div>
            <div className="an-state-sub">Check your connection and try again.</div>
            <button type="button" className="an-retry" onClick={load}>Retry</button>
          </div>
        </div>
      </div>
    );
  }

  const trend = stats?.attempts_trend || [];
  const byExam = stats?.by_exam || {};

  if (!trend.length) {
    return (
      <div className="an">
        <header className="an-header"><h1>Performance</h1></header>
        <div className="an-body">
          <div className="an-state">
            <div className="an-state-title">Nothing to analyse yet</div>
            <div className="an-state-sub">Finish your first test and your accuracy, trend and weak areas appear here.</div>
            <button type="button" className="an-cta" onClick={() => navigate('/schedule')}>Take a test</button>
          </div>
        </div>
      </div>
    );
  }

  const overall = Math.round(trend.reduce((a, t) => a + t.percentage, 0) / trend.length);
  const { r, c, offset } = ring(overall);

  const exams = Object.entries(byExam)
    .map(([id, list]) => ({
      id,
      label: examLabel(id),
      pct: Math.round(list.reduce((a, b) => a + b, 0) / list.length),
      count: list.length,
    }))
    .sort((a, b) => b.count - a.count);

  const last7 = trend.slice(-7).map(t => ({
    name: new Date(t.date).toLocaleDateString('en-IN', { day: 'numeric' }),
    score: t.percentage,
  }));

  return (
    <div className="an">
      <header className="an-header"><h1>Performance</h1></header>

      <div className="an-body">
        <section className="an-card an-overall">
          <div>
            <div className="an-label">Average score</div>
            <div className="an-big">{overall}%</div>
            <div className="an-sub">Marks scored out of total marks, averaged over {trend.length} test{trend.length === 1 ? '' : 's'}</div>
          </div>
          <svg className="an-ring" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
            <circle
              cx="32" cy="32" r={r} fill="none" stroke="var(--blue)" strokeWidth="6"
              strokeLinecap="round" strokeDasharray={c} strokeDashoffset={offset}
              transform="rotate(-90 32 32)"
            />
          </svg>
        </section>

        <section className="an-card">
          <h2 className="an-card-title">By exam</h2>
          {exams.map(e => (
            <div key={e.id} className="an-bar-row">
              <div className="an-bar-head">
                <span className="an-bar-name">{e.label}</span>
                <span className="an-bar-pct">{e.pct}%</span>
              </div>
              <div className="an-bar"><span style={{ width: `${e.pct}%` }} /></div>
              <div className="an-bar-meta">{e.count} test{e.count === 1 ? '' : 's'}</div>
            </div>
          ))}
        </section>

        {last7.length > 1 && (
          <section className="an-card">
            <h2 className="an-card-title">Last {last7.length} tests</h2>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={last7} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--ink-3)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--ink-3)" fontSize={12} domain={[0, 100]} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 13 }}
                  labelStyle={{ color: 'var(--ink-2)' }}
                  formatter={(v) => [`${v}%`, 'Score']}
                />
                <Line type="monotone" dataKey="score" stroke="var(--blue)" strokeWidth={2} dot={{ fill: 'var(--blue)', r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </section>
        )}

        {/* Rank among ParikshaPro students only — never a real-exam rank. */}
        {ranks && (() => {
          const ranked = ranks.filter(r => r.all);
          return (
            <button type="button" className="an-card an-link" onClick={() => navigate('/rankings')}>
              <Trophy size={20} className="an-link-icon" />
              <span className="an-link-text">
                <span className="an-link-title">Rankings</span>
                {ranked.length === 0 && <span className="an-link-sub">See where you stand among ParikshaPro students</span>}
                {ranked.map(r => (
                  <span key={r.exam} className="an-link-sub">
                    {r.exam_name || examLabel(r.exam)}: rank {r.all.rank} of {r.all.total}
                    {r.state ? `, rank ${r.state.rank} of ${r.state.total} in your state` : ''}
                  </span>
                ))}
                {ranked.length > 0 && <span className="an-link-sub">Among ParikshaPro students</span>}
              </span>
              <ChevronRight size={18} className="an-link-chev" />
            </button>
          );
        })()}

        {/* Topics are real, but they live on the attempt, not here. Rather than
            fake a weak-topic list, send the student to the analysis that has
            actually been computed for their last paper. */}
        <button type="button" className="an-card an-link" onClick={() => navigate('/my-tests')}>
          <Sparkles size={20} className="an-link-icon" />
          <span className="an-link-text">
            <span className="an-link-title">Weak topics</span>
            <span className="an-link-sub">Open any test&apos;s AI analysis to see the topics behind these scores</span>
          </span>
          <ChevronRight size={18} className="an-link-chev" />
        </button>
        <button type="button" className="an-card an-link" onClick={() => navigate('/roadmap')}>
          <Milestone size={20} className="an-link-icon" />
          <span className="an-link-text">
            <span className="an-link-title">Exam roadmap</span>
            <span className="an-link-sub">Subjects and topics to study, as a checklist you keep yourself</span>
          </span>
          <ChevronRight size={18} className="an-link-chev" />
        </button>
      </div>
    </div>
  );
}
