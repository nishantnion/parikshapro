import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronDown, Check, BookOpen, Info, TriangleAlert } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { EXAM_LABELS } from './shared';
import { ROADMAPS, ROADMAP_LAST_REVIEWED } from '../data/roadmaps';
import '../styles/screens-roadmap.css';

// Preparation roadmap. The content lives in data/roadmaps.js.
//
// This screen is a checklist the student keeps. Nothing here reads their test
// results: /user/stats has no per-topic data, so there is no "you are X%
// ready", no weak-topic ranking and no weightage anywhere on it.

const STORE = (exam) => `pp_roadmap_v1_${exam}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Flatten one exam's data into what the screen draws, once.
const build = (r) => {
  const names = {};
  r.subjects.forEach(s => s.kind !== 'tasks' && Object.values(s.topics).flat().forEach(t => { names[t] = (names[t] || 0) + 1; }));
  const subjects = r.subjects.map(s => {
    const groups = r.stages
      .filter(st => s.topics[st.id]?.length)
      .map(st => ({
        stage: st,
        items: s.topics[st.id].map(t => ({
          id: `${s.id}/${slug(t)}`,
          name: t,
          // A name that exists in two subjects (Biomolecules, Data Sufficiency) needs the
          // subject so the notes are about the right one.
          notes: s.kind === 'tasks' ? null : names[t] > 1 ? `${t} (${s.name})` : t,
        })),
      }));
    return { id: s.id, name: s.name, tasks: s.kind === 'tasks', groups, ids: groups.flatMap(g => g.items.map(i => i.id)) };
  });
  return { subjects, all: new Set(subjects.flatMap(s => s.ids)) };
};

// localStorage can throw (private mode, blocked storage). Reads fall back to
// "nothing ticked"; a failed write is reported on screen, never thrown.
const load = (exam, all) => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE(exam)) || '[]');
    return new Set(Array.isArray(v) ? v.filter(id => all.has(id)) : []);
  } catch { return new Set(); }
};

function ExamPicker({ targets, others, current, onPick }) {
  const pill = (id) => (
    <button key={id} type="button" className={`rm-pill${id === current ? ' on' : ''}`} aria-pressed={id === current} onClick={() => onPick(id)}>
      {EXAM_LABELS[id] || id}
    </button>
  );
  return (
    <div className="rm-picker" role="group" aria-label="Choose an exam">
      {targets.map(pill)}
      {targets.length > 0 && others.length > 0 && <span className="rm-picker-sep" aria-hidden="true" />}
      {others.map(pill)}
    </div>
  );
}

function Bar({ done, total }) {
  return <div className="rm-bar" aria-hidden="true"><span style={{ width: total ? `${(done / total) * 100}%` : 0 }} /></div>;
}

function RoadmapBody({ exam, roadmap }) {
  const navigate = useNavigate();
  const model = useMemo(() => build(roadmap), [roadmap]);
  const [ticked, setTicked] = useState(() => load(exam, model.all));
  const [saveFailed, setSaveFailed] = useState(false);
  const [open, setOpen] = useState(() => new Set(model.subjects.slice(0, 1).map(s => s.id)));

  const toggle = (id) => {
    const next = new Set(ticked);
    next.has(id) ? next.delete(id) : next.add(id);
    setTicked(next);
    try { localStorage.setItem(STORE(exam), JSON.stringify([...next])); setSaveFailed(false); } catch { setSaveFailed(true); }
  };
  const flip = (id) => setOpen(o => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const total = model.all.size;
  const done = ticked.size;

  return (
    <>
      <section className="rm-card" aria-label="About this roadmap">
        <h2 className="rm-exam">{EXAM_LABELS[exam] || exam}</h2>
        <p className="rm-about">{roadmap.about}</p>

        <div className="rm-note"><Info size={16} aria-hidden="true" /><span>Based on the commonly published syllabus. Confirm with the official notification before you rely on it. Last reviewed {ROADMAP_LAST_REVIEWED}.</span></div>
        {roadmap.caveat && <div className="rm-note warn"><TriangleAlert size={16} aria-hidden="true" /><span>{roadmap.caveat}</span></div>}

        <div className="rm-overall">
          <div className="rm-overall-head"><span>Your checklist</span><strong>{done} of {total} ticked</strong></div>
          <Bar done={done} total={total} />
          <p className="rm-fine">You tick these yourself. This list does not read your test results, so it cannot tell you what you know or what to study first. The order is our suggestion, not an official one.</p>
        </div>
        {saveFailed && <div className="rm-note warn"><TriangleAlert size={16} aria-hidden="true" /><span>Your ticks could not be saved on this device (private browsing?). They will reset when you leave this page.</span></div>}
      </section>

      <section className="rm-card" aria-label="Stages">
        <h2 className="rm-h">How the stages work</h2>
        <ol className="rm-stages">
          {roadmap.stages.map(st => <li key={st.id}><strong>{st.name}</strong><span>{st.purpose}</span></li>)}
        </ol>
      </section>

      {model.subjects.map(s => {
        const sd = s.ids.filter(id => ticked.has(id)).length;
        const isOpen = open.has(s.id);
        const panel = `rm-panel-${s.id}`;
        return (
          <section key={s.id} className="rm-card rm-subject">
            <button type="button" className="rm-sub-head" aria-expanded={isOpen} aria-controls={panel} onClick={() => flip(s.id)}>
              <span className="rm-sub-text">
                <span className="rm-sub-name">{s.name}</span>
                <span className="rm-sub-count">{sd} of {s.ids.length} ticked</span>
              </span>
              <ChevronDown size={20} className={`rm-chev${isOpen ? ' open' : ''}`} aria-hidden="true" />
            </button>
            <Bar done={sd} total={s.ids.length} />

            {isOpen && (
              <div id={panel} className="rm-panel">
                {s.groups.map(g => (
                  <div key={g.stage.id} className="rm-group">
                    <div className="rm-stage-name">{g.stage.name}</div>
                    <ul className="rm-list">
                      {g.items.map(it => (
                        <li key={it.id} className="rm-row">
                          <label className="rm-check">
                            <input type="checkbox" checked={ticked.has(it.id)} onChange={() => toggle(it.id)} />
                            <span className="rm-box" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
                            <span className="rm-topic">{it.name}</span>
                          </label>
                          {it.notes && (
                            <button type="button" className="rm-notes" aria-label={`Notes on ${it.name}`} onClick={() => navigate(`/study?${new URLSearchParams({ exam, topic: it.notes })}`)}>
                              <BookOpen size={16} aria-hidden="true" /><span>Notes</span>
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <button type="button" className="rm-test" onClick={() => navigate('/schedule')}>Take a test</button>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

export default function Roadmap() {
  const navigate = useNavigate();
  const { exam: param } = useParams();
  const { user } = useAuth();

  const targets = (Array.isArray(user?.target_exams) ? user.target_exams : []).filter(id => has(ROADMAPS, id));
  const others = Object.keys(ROADMAPS).filter(id => !targets.includes(id));
  const exam = param || targets[0] || null;
  const known = exam && has(ROADMAPS, exam);

  const back = () => navigate(window.history.state?.idx > 0 ? -1 : '/dashboard');
  const pick = (id) => navigate(`/roadmap/${id}`, { replace: true });

  return (
    <div className="rm">
      <header className="rm-head">
        <button type="button" className="rm-back" aria-label="Go back" onClick={back}><ChevronLeft size={24} strokeWidth={2} /></button>
        <div className="rm-title">Roadmap</div>
      </header>

      <div className="rm-body">
        <ExamPicker targets={targets} others={others} current={known ? exam : null} onPick={pick} />

        {known && <RoadmapBody key={exam} exam={exam} roadmap={ROADMAPS[exam]} />}

        {!known && (
          <section className="rm-card rm-empty">
            <h2 className="rm-h">{exam ? 'No roadmap for that exam' : 'Choose an exam'}</h2>
            <p className="rm-about">
              {exam
                ? 'We do not have a roadmap for that exam. Pick one of the exams above.'
                : 'You have not set a target exam yet, so pick the one you are preparing for above to see its roadmap.'}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
