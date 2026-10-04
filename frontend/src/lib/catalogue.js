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
import { learnExams } from '../pages/shared';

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
// cached list still has status 'ready'; `fresh` says whether the network has answered.
let state = cached
  ? { status: 'ready', fresh: false, categories: cached.categories, groups: cached.groups, at: 0 }
  : { status: 'loading', fresh: false, categories: [], groups: [], at: 0 };
if (cached) learnExams(cached.categories);

const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach(f => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

let inflight = null;
export const loadCatalogue = (force = false) => {
  if (inflight) return inflight;
  if (!force && state.fresh && Date.now() - state.at < FRESH_MS) return Promise.resolve(state);
  inflight = examAPI.categories()
    .then(({ data }) => {
      const categories = Array.isArray(data.categories) ? data.categories : [];
      const groups = Array.isArray(data.groups) ? data.groups : [];
      learnExams(categories);
      set({ status: 'ready', fresh: true, categories, groups, at: Date.now() });
      try {
        const competitive = categories.filter(c => c.family !== 'olympiad');
        localStorage.setItem(KEY, JSON.stringify({ categories: competitive, groups }));
      } catch { /* storage full or blocked: the in-memory copy still works */ }
    })
    .catch(() => {
      // Keep whatever list we already had; only an empty screen becomes an error.
      set(state.categories.length ? { fresh: false } : { status: 'error' });
    })
    .finally(() => { inflight = null; });
  return inflight;
};

export const retryCatalogue = () => { if (!state.categories.length) set({ status: 'loading' }); return loadCatalogue(true); };

// { status, fresh, categories, groups, competitive, olympiad, byId }
export function useCatalogue() {
  const s = useSyncExternalStore(subscribe, () => state);
  useEffect(() => { loadCatalogue(); }, []);
  const olympiad = s.categories.filter(c => c.family === 'olympiad');
  const competitive = s.categories.filter(c => c.family !== 'olympiad');
  return { ...s, competitive, olympiad, byId: (id) => s.categories.find(c => c.id === id) || null };
}

// "+4/−1", "+1, no negative marking", with "(varies by section)" when any section differs.
export const markingLine = (e) => {
  const m = e && e.marking_scheme;
  if (!m || typeof m.correct !== 'number') return '';
  const wrong = Math.abs(Number(m.wrong) || 0);
  const base = wrong ? `+${m.correct}/−${wrong}` : `+${m.correct}, no negative`;
  const varies = (e.sections || []).some(s => s.marking && (s.marking.correct !== m.correct || s.marking.wrong !== m.wrong));
  return varies ? `${base} (varies by section)` : base;
};

// Every word typed must appear in the name or the id, so "ssc cgl" and "cgl ssc" both work.
export const matchesQuery = (e, q) => {
  const hay = `${e.name} ${String(e.id).replace(/_/g, ' ')}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
};
