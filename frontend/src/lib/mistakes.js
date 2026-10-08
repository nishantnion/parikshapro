// "Practise your mistakes": which questions this DEVICE has already fixed. Only localStorage, never sent anywhere except as the
// opaque question keys in the `exclude` of GET /user/mistakes, so a fixed question is not offered again. A new phone, cleared
// app data or private mode starts again: that is said on screen. Newest last; capped so it cannot grow without bound.
export const FIXED_KEY = 'pp_mistakes_fixed_v1';
export const FIXED_CAP = 500;
const KEY_RE = /^[a-f0-9]{10}$/;
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export const readFixed = (s = store()) => {
  try { const v = JSON.parse(s?.getItem(FIXED_KEY) || '[]'); return Array.isArray(v) ? v.filter(k => typeof k === 'string' && KEY_RE.test(k)).slice(-FIXED_CAP) : []; } catch { return []; }
};

// Adds keys (a repeat moves to the end) and returns the stored list. A full or blocked storage just means it is not remembered.
export const markFixed = (keys, s = store()) => {
  const next = [...new Set([...readFixed(s).filter(k => !keys.includes(k)), ...keys.filter(k => KEY_RE.test(k))])].slice(-FIXED_CAP);
  try { s?.setItem(FIXED_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
  return next;
};

// The `exclude` query value: keys fixed on this device plus any extra (a set already shown in this visit). undefined when empty.
export const excludeParam = (extra = [], s = store()) => [...new Set([...readFixed(s), ...extra.filter(k => KEY_RE.test(k))])].join(',') || undefined;
