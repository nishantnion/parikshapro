// Small helpers shared by the Question bank screens.

// What the series picker offers when GET /exams/categories has no olympiad entry. That list
// carries olympiad series only while the STUDENT flag is on, but the bank is built before
// launch, and the admin endpoints have no "list series" call of their own. Keep in step with
// SERIES in backend/utils/olympiad.js; the coverage payload is the truth for sections.
export const FALLBACK_SERIES = [{ id: 'sof_imo', name: 'SOF IMO', classes: [6, 7, 8, 9, 10], variants: [{ id: 'level1', label: 'Level 1' }] }];

// The backend's rule for a build topic (routes/olympiad.js): 3-120 characters from this set.
export const TOPIC_RE = /^[\p{L}\p{N} ,.'&()/+:-]+$/u;
export const TOPIC_HELP = "Letters, numbers, spaces and , . ' & ( ) / + : - only, 3 to 120 characters.";
export const DEFAULT_MAX_COUNT = 20;        // the server default (OLYMPIAD_BUILD_MAX); it answers 400 with the real figure
export const CHUNK = 10;                    // questions per provider call, as in the server

export const plannedCalls = (count, verify) => Math.ceil(count / CHUNK) * (verify ? 2 : 1);

// One plain-words shape for every failed request: { status, reason, message, retryAt }.
export function apiError(e) {
  const r = e && e.response;
  if (!r) return { status: 0, reason: 'network', message: 'Could not reach the server. Check the connection and try again.' };
  const d = r.data || {};
  const base = { status: r.status, reason: d.reason || null, retryAt: d.retry_at || null };
  if (r.status === 401) return { ...base, message: 'Your session has expired. Sign in again.' };
  if (r.status === 403) return { ...base, message: 'This needs an admin account.' };
  if (r.status === 429 && !d.reason) return { ...base, reason: 'rate_limit', message: 'Too many requests in a minute. Wait a little and try again.' };
  if (r.status >= 500 && !d.reason) return { ...base, message: d.error || 'The server hit a problem. Nothing was changed; try again.' };
  return { ...base, message: d.error || `Request failed (${r.status}).` };
}

// retry_at is an ISO instant; admins read it in local time.
export const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return iso; } };

// What each failure of POST /admin/bank/build means for the person at the keyboard.
export function buildErrorText(err) {
  switch (err.reason) {
    case 'build_in_flight': return 'An identical build (same class, section and topic) is already running. Wait for it, then check the Review tab for its drafts.';
    case 'build_cap': return `The daily bank-build limit is used up.${err.retryAt ? ` It resets ${fmtWhen(err.retryAt)}.` : ''}`;
    case 'global_ceiling': return `Today's AI provider budget is used up (students and bank builds share it).${err.retryAt ? ` It resets ${fmtWhen(err.retryAt)}.` : ''} Nothing was spent.`;
    case 'no_provider': return 'No AI provider key is configured on the server, so nothing can be generated.';
    case 'verifier_unavailable': return err.message;
    default: return err.message;
  }
}

export const STATUS_LABEL = { draft: 'Draft', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended' };
export const STATUS_BADGE = { draft: 'badge-gray', approved: 'badge-green', rejected: 'badge-red', suspended: 'badge-gold' };

// "A) 42" -> "42"; the key letter is stored separately.
export const bareOption = (o, i) => String(o).replace(new RegExp(`^\\s*${'ABCD'[i]}\\s*[).:]\\s*`), '');
export const LETTERS = ['A', 'B', 'C', 'D'];

export const FLAG_REASON = { wrong_answer: 'Says the key is wrong', ambiguous: 'Ambiguous', typo: 'Typo', off_syllabus: 'Off syllabus', other: 'Other' };

export const isTyping = (t) => !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
