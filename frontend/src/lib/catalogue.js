// The exam catalogue, fetched once and shared by every screen that lists exams.
//
// GET /exams/categories is the one list: 83 competitive exams in groups, plus the School
// Olympiad series while the backend flag is on. Screens must not keep their own id lists.
//
// Two things matter on a patchy phone connection:
//  * The competitive part is kept in localStorage, so the picker opens instantly the second
//    time and still works when the request fails.
//  * Olympiad entries are NEVER cached. They come only from a fresh response, so a flag that
//    has been switched off cannot leave an olympiad row behind on someone's phone.
import { useEffect, useSyncExternalStore } from 'react';
import { examAPI } from '../api';
import { learnExams, num2 } from '../pages/shared';

const KEY = 'pp_catalogue_v1';
const FRESH_MS = 60 * 1000;           // same as the backend's own cache of the flag and the listing

const readCache = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && Array.isArray(v.categories) && Array.isArray(v.groups) && v.categories.length) return v;
  } catch { /* unreadable: behave as if there is no cache */ }
  return null;
};

const cached = readCache();
// status: 'loading' (nothing to show yet) | 'ready' | 'error' (nothing to show). A stale
// cached list still has status 'ready'; `fresh` says whether the network has answered, and
// `failed` that the last attempt did not, so a screen waiting on an id that only a fresh
// answer can contain (an olympiad series) can stop waiting and say so.
let state = cached
  ? { status: 'ready', fresh: false, failed: false, categories: cached.categories, groups: cached.groups, at: 0 }
  : { status: 'loading', fresh: false, failed: false, categories: [], groups: [], at: 0 };
if (cached) learnExams(cached.categories);

const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach(f => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

let inflight = null;
export const loadCatalogue = (force = false) => {
  if (inflight) return inflight;
  if (!force && state.fresh && Date.now() - state.at < FRESH_MS) return Promise.resolve(state);
  set({ failed: false });
  inflight = examAPI.categories()
    .then(({ data }) => {
      // A 200 with no usable list is a failure, never a reason to replace a good cached list.
      // (The server always offers at least the legacy exams.)
      if (!data || !Array.isArray(data.categories) || data.categories.length === 0) throw new Error('empty catalogue');
      const categories = data.categories;
      const groups = Array.isArray(data.groups) ? data.groups : [];
      learnExams(categories);
      set({ status: 'ready', fresh: true, failed: false, categories, groups, at: Date.now() });
      try {
        const competitive = categories.filter(c => c.family !== 'olympiad');
        // paper_questions / paper_duration_minutes are the server's PAPER_QUESTIONS_CAP at the moment of the response: never cached, so a number from an
        // older response (or an older build, which had none) can never be shown as what the next paper will have.
        localStorage.setItem(KEY, JSON.stringify({ categories: competitive.map((c) => { const o = { ...c }; delete o.paper_questions; delete o.paper_duration_minutes; return o; }), groups }));
      } catch { /* storage full or blocked: the in-memory copy still works */ }
    })
    .catch(() => {
      // Keep whatever list we already had; only an empty screen becomes an error.
      set(state.categories.length ? { fresh: false, failed: true } : { status: 'error', failed: true });
    })
    .finally(() => { inflight = null; });
  return inflight;
};

export const retryCatalogue = () => { if (!state.categories.length) set({ status: 'loading' }); return loadCatalogue(true); };

// { status, fresh, failed, categories, groups, competitive, olympiad }
export function useCatalogue() {
  const s = useSyncExternalStore(subscribe, () => state);
  useEffect(() => { loadCatalogue(); }, []);
  const olympiad = s.categories.filter(c => c.family === 'olympiad');
  const competitive = s.categories.filter(c => c.family !== 'olympiad');
  return { ...s, competitive, olympiad };
}

// "+4/−1", "+1, no negative", with "(varies by section)" when a section is marked differently.
// "No negative" is claimed only when neither the exam-level scheme nor any section that has its
// own marking takes marks off, so MHT CET (+1/0, Maths +2/0) reads "no negative" and a paper with
// one penalised section never does. Most competitive sections carry no marking of their own.
export const markingLine = (e) => {
  const m = e && e.marking_scheme;
  if (!m || typeof m.correct !== 'number') return '';
  const wrong = Math.abs(Number(m.wrong) || 0);
  const own = (e.sections || []).filter(s => s && s.marking);
  const varies = own.some(s => s.marking.correct !== m.correct || s.marking.wrong !== m.wrong);
  const anyNeg = wrong > 0 || own.some(s => Math.abs(Number(s.marking.wrong) || 0) > 0);
  const base = wrong ? `+${num2(m.correct)}/−${num2(wrong)}` : anyNeg ? `+${num2(m.correct)}` : `+${num2(m.correct)}, no negative`;
  return varies ? `${base} (varies by section)` : base;
};

// Every word typed must appear in the name or the id, so "ssc cgl" and "cgl ssc" both work.
export const matchesQuery = (e, q) => {
  const hay = `${e.name} ${String(e.id).replace(/_/g, ' ')}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
};
