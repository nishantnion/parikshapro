// The roadmap's shape and the student's ticks, shared by the Roadmap screen and
// Home so both count the same total. Pure data — no React.
//
// The storage key is exactly what the Roadmap screen has always written, so
// moving this out loses nobody's ticks.
import { ROADMAPS } from '../data/roadmaps';

export const STORE = (exam) => `pp_roadmap_v1_${exam}`;
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Flatten one exam's data into what the screens draw, once.
export const build = (r) => {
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
// "nothing ticked"; callers decide how to report a failed write.
export const load = (exam, all) => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE(exam)) || '[]');
    return new Set(Array.isArray(v) ? v.filter(id => all.has(id)) : []);
  } catch { return new Set(); }
};

// What Home shows about a roadmap: totals, progress, and the next thing to do.
//
// "Next" walks stages in order and, inside a stage, subjects in order — the
// order the student is meant to work in — and returns the first item that is not
// ticked yet. Task rows (previous papers, mocks) count toward the total but are
// never offered as "next", because the card's action is study notes and a task
// has none.
export const roadmapSummary = (examId) => {
  // Own keys only. `ROADMAPS["constructor"]` is a function, and target_exams is a
  // free-form list the profile route does not validate, so a prototype name would
  // otherwise reach build() and throw while Home renders.
  const r = Object.prototype.hasOwnProperty.call(ROADMAPS, examId) ? ROADMAPS[examId] : null;
  if (!r) return null;
  const model = build(r);
  const ticked = load(examId, model.all);
  const total = model.all.size;
  const done = ticked.size;
  // Task rows (previous papers, mocks) count toward progress but are not "topics",
  // so the not-started copy counts only the syllabus.
  const topics = model.subjects.filter(sb => !sb.tasks).reduce((n, sb) => n + sb.ids.length, 0);

  let next = null;
  let first = null;
  for (const stage of r.stages) {
    for (const subject of model.subjects) {
      if (subject.tasks) continue;
      const group = subject.groups.find(g => g.stage.id === stage.id);
      if (!group) continue;
      for (const item of group.items) {
        if (!first) first = { subject: subject.name, name: item.name, notes: item.notes };
        if (!next && !ticked.has(item.id)) next = { subject: subject.name, name: item.name, notes: item.notes };
      }
    }
  }
  return { total, topics, done, stages: r.stages.length, next, first };
};
