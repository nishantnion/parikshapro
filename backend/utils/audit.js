// Admin audit log writer (docs/admin-portal.md §5). Table: admin_audit_log, docs/migrations/2026-10-admin-audit.sql.
//
//   audit(req, { action, target_type, target_id, before, after, reason }, { transaction })
//
// ONE RULE decides fail-open vs fail-closed, so it cannot be misused by accident:
//   * with `transaction`  -> the row is inserted in the caller's DB transaction and any error THROWS, so the caller's
//     change rolls back (no audit row = no change). Use it for money / role / plan / credit changes.
//   * without             -> best effort. It never throws (not even on bad input); a failure is logged and null returned.
//     An entry whose diff is empty (nothing changed) is not written.
//
// `before` / `after` are plain objects of the target's current / new values. Only the fields listed for that target_type
// in FIELDS are ever stored, and only as { field: [before, after] } for fields that actually changed. A `mark` field is
// stored as ['[redacted]', '[redacted]'] (the fact of a change, never the content). Everything else is dropped, so a
// caller cannot leak a name, email, password, token or message body by passing it. Values are also capped: a long string
// or an object is replaced by a marker. No IP and no user agent are stored.
const { AdminAuditLog } = require('../models');

const FIELDS = {
  user: { allow: ['plan_type', 'tests_remaining', 'is_verified', 'role'] },
  contest: { allow: ['title', 'exam_category_id', 'scheduled_at', 'duration_minutes', 'status', 'max_participants', 'enrollment_fee'], mark: ['prize_description'] },
  forum_post: { allow: ['status', 'is_pinned'] },
  forum_reply: { allow: ['status'] },
  bank_question: { allow: ['review_status', 'correct', 'verifier_ok'], mark: ['question', 'options', 'solution', 'topic'] },
  flag: { allow: ['status', 'question_review_status'] },
  bank_build: { allow: ['series_id', 'class_level', 'variant', 'section_name', 'count', 'verify'], mark: ['topic'] },
  broadcast: { allow: ['type', 'plan', 'title_len', 'body_len', 'recipients'] },       // lengths and the audience, never the text
  mentor: { allow: ['is_active', 'exams', 'languages'], mark: ['name', 'headline', 'bio', 'experience', 'photo_url'] },
  test_mail: { allow: ['template', 'outcome'] },                                         // which sample, and sent / not_configured / send_failed / not_sent; the recipient is TEST_MAIL_TO if set, else the actor's own email; never from the request
  mentor_request: { allow: ['status'], mark: ['admin_note'] },                          // message_to_student is not recorded at all
};
const REDACTED = '[redacted]';
const MAX_STR = 120;

// One storable scalar (or short array of them); anything else becomes a marker rather than being stored.
const clean = (v) => {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return v.length > MAX_STR ? `[${v.length} chars]` : v;
  if (Array.isArray(v)) return v.length <= 20 && v.every(x => typeof x === 'string' ? x.length <= 40 : (typeof x === 'number' && Number.isFinite(x))) ? v : '[list]';
  return '[object]';
};
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// { field: [before, after] } for the allow-listed fields that actually changed (compared on the raw values, so two long
// strings that differ are still a change). Unknown target_type -> {} (stores nothing).
const raw = (o, k) => (o[k] instanceof Date ? o[k].toISOString() : (o[k] ?? null));
const diff = (target_type, before, after) => {
  before = before || {}; after = after || {};
  const f = Object.hasOwn(FIELDS, target_type) ? FIELDS[target_type] : null; const out = {};
  if (!f) return out;
  for (const k of f.allow) if (!same(raw(before, k), raw(after, k))) out[k] = [clean(before[k]), clean(after[k])];
  for (const k of (f.mark || [])) if (!same(raw(before, k), raw(after, k))) out[k] = [REDACTED, REDACTED];
  return out;
};

const audit = async (req, { action, target_type, target_id, before, after, reason } = {}, { transaction } = {}) => {
  const strict = !!transaction;
  try {
    if (!req || !req.user || !req.user.id) throw new Error('no actor');
    if (typeof action !== 'string' || !/^[a-z_]+\.[a-z_]+$/.test(action) || action.length > 48) throw new Error('bad action');
    if (!Object.hasOwn(FIELDS, target_type)) throw new Error('unknown target_type');
    const changes = diff(target_type, before, after);
    // Best effort: a write that changed nothing is not worth a row. Strict always writes, so a change to a field that was
    // never added to FIELDS still leaves a trace instead of silently going unaudited.
    if (!strict && !Object.keys(changes).length) return null;
    const row = {
      actor_id: req.user.id, actor_role: String(req.user.role).slice(0, 20), action, target_type,
      target_id: target_id === undefined || target_id === null ? null : String(target_id).slice(0, 64),
      changes,
      reason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : null,
    };
    return await AdminAuditLog.create(row, transaction ? { transaction } : undefined);
  } catch (err) {
    if (strict) throw err;
    console.error('[audit] not written:', action, String(err && err.message).slice(0, 200));   // ids and the error text only
    return null;
  }
};

module.exports = { audit, diff, FIELDS };
