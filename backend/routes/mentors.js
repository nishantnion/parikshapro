// Mentorship — plumbing only. The founder adds real mentors; a student sends one
// of them a short message; the founder reads it and answers. There is no
// payment, no scheduling, no chat: anything beyond the message happens off the
// platform. Guide and curl recipes: docs/mentorship.md.
//
// Switch: app_settings.mentorship_enabled (utils/settings.js), OFF by default
// and OFF if the database cannot be read. While off the list is empty and every
// request endpoint answers 403, so nothing can be sent to a mentor who has not
// agreed to receive it.
const router = require('express').Router();
const adminRouter = require('express').Router();
const { UniqueConstraintError } = require('sequelize');
const { auth, adminAuth } = require('../middleware/auth');
const { User, ExamCategory, Mentor, MentorRequest } = require('../models');
const { notify } = require('../utils/notify');
const { mentorshipEnabled } = require('../utils/settings');
const { audit } = require('../utils/audit');

const fail = (res, err) => (console.error('[mentors]', err), res.status(500).json({ error: 'Something went wrong' }));
const STATUSES = ['pending', 'accepted', 'declined', 'completed'];
const MAX_PENDING = 3;          // per student, across all mentors
const MSG_MIN = 10, MSG_MAX = 500;

// What a student may see of a mentor. Whitelisted, not "everything minus": a
// column added later stays private until someone decides otherwise.
const publicMentor = (m) => ({ id: m.id, name: m.name, headline: m.headline, bio: m.bio, exams: m.exams || [], languages: m.languages || [], experience: m.experience, photo_url: m.photo_url });

// ════════════════════════════════════════════════════════════════════════════
// STUDENT — /api/mentors
// ════════════════════════════════════════════════════════════════════════════

router.get('/', auth, async (req, res) => {
  try {
    if (!(await mentorshipEnabled())) return res.json({ mentors: [] });
    const mentors = await Mentor.findAll({ where: { is_active: true }, order: [['created_at', 'ASC']], limit: 100 });
    const exam = typeof req.query.exam === 'string' ? req.query.exam : '';
    res.json({ mentors: mentors.filter(m => !exam || (m.exams || []).includes(exam)).map(publicMentor) });
  } catch (err) { fail(res, err); }
});

router.get('/requests/mine', auth, async (req, res) => {
  try {
    if (!(await mentorshipEnabled())) return res.json({ requests: [] });
    const rows = await MentorRequest.findAll({
      where: { user_id: req.user.id }, order: [['created_at', 'DESC']], limit: 50,
      include: [{ model: Mentor, attributes: ['id', 'name'] }],
    });
    // admin_note is deliberately absent: it is the founder's private scratchpad.
    res.json({ requests: rows.map(r => ({ id: r.id, mentor_id: r.mentor_id, mentor_name: r.Mentor?.name || null, message: r.message, status: r.status, created_at: r.created_at, updated_at: r.updated_at })) });
  } catch (err) { fail(res, err); }
});

router.post('/:id/request', auth, async (req, res) => {
  try {
    if (!(await mentorshipEnabled())) return res.status(403).json({ error: 'Mentorship is not open yet' });
    const mentor = await Mentor.findOne({ where: { id: req.params.id, is_active: true } });
    if (!mentor) return res.status(404).json({ error: 'Mentor not found' });

    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < MSG_MIN || message.length > MSG_MAX) return res.status(400).json({ error: `Write ${MSG_MIN} to ${MSG_MAX} characters.` });

    const uid = req.user.id;
    if (await MentorRequest.count({ where: { user_id: uid, mentor_id: mentor.id, status: 'pending' } })) return res.status(409).json({ error: 'You already have a pending request with this mentor.', reason: 'duplicate' });
    if (await MentorRequest.count({ where: { user_id: uid, status: 'pending' } }) >= MAX_PENDING) return res.status(409).json({ error: `You can have ${MAX_PENDING} requests waiting at a time. Wait for a reply before sending more.`, reason: 'cap' });

    let request;
    try {
      // pending_key's UNIQUE index is what actually stops two concurrent taps.
      request = await MentorRequest.create({ user_id: uid, mentor_id: mentor.id, message, status: 'pending', pending_key: `${uid}:${mentor.id}` });
    } catch (err) {
      if (err instanceof UniqueConstraintError) return res.status(409).json({ error: 'You already have a pending request with this mentor.', reason: 'duplicate' });
      throw err;
    }

    // Tell the founder through the channel that exists (in-app row + push to
    // every admin's devices). Best-effort: a notification failure must not turn
    // a saved request into an error the student would retry. Names only — the
    // message itself is read in the admin list. `audience: 'admin'` keeps the app
    // from routing the founder's tap to the student screen.
    User.findAll({ where: { role: ['admin', 'superadmin'] }, attributes: ['id'] })
      .then(admins => Promise.all(admins.map(a => notify({ user_id: a.id, type: 'system', title: 'New mentor request', body: `${req.user.name} wants to talk to ${mentor.name}.`, metadata: { mentor_request_id: request.id, audience: 'admin' } }))))
      .catch(err => console.error('[mentors] admin notify failed:', err.message));

    res.status(201).json({ request: { id: request.id, mentor_id: mentor.id, mentor_name: mentor.name, message: request.message, status: request.status, created_at: request.created_at, updated_at: request.updated_at } });
  } catch (err) { fail(res, err); }
});

// ════════════════════════════════════════════════════════════════════════════
// ADMIN — /api/admin/mentors, /api/admin/mentor-requests
// Works whether or not the flag is on: the founder adds mentors BEFORE turning
// the feature on.
// ════════════════════════════════════════════════════════════════════════════

const cleanList = (v, maxItems, maxLen) => (Array.isArray(v) && v.length <= maxItems && v.every(s => typeof s === 'string' && s.trim() && s.trim().length <= maxLen)) ? [...new Set(v.map(s => s.trim()))] : null;

// Validates a create (all required) or update (any subset) body. Returns
// { error } or { data } with only whitelisted keys — never req.body wholesale.
const parseMentor = async (b = {}, partial) => {
  const d = {}, has = (k) => b[k] !== undefined;
  if (!partial || has('name')) { if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 100) return { error: 'name is required (max 100 chars)' }; d.name = b.name.trim(); }
  if (has('headline')) { if (typeof b.headline !== 'string' || b.headline.trim().length > 160) return { error: 'headline: max 160 chars' }; d.headline = b.headline.trim(); }
  if (has('bio')) { if (typeof b.bio !== 'string' || b.bio.trim().length > 3000) return { error: 'bio: max 3000 chars' }; d.bio = b.bio.trim(); }
  if (has('experience')) { if (typeof b.experience !== 'string' || b.experience.trim().length > 200) return { error: 'experience: max 200 chars' }; d.experience = b.experience.trim(); }
  if (has('languages')) { const l = cleanList(b.languages, 10, 30); if (!l) return { error: 'languages must be an array of short strings' }; d.languages = l; }
  if (!partial || has('exams')) {
    const e = cleanList(b.exams, 20, 30); if (!e || !e.length) return { error: 'exams must be a non-empty array of exam ids' };
    const known = await ExamCategory.count({ where: { id: e } });
    if (known !== e.length) return { error: 'exams contains an unknown exam id' };
    d.exams = e;
  }
  if (has('is_active')) { if (typeof b.is_active !== 'boolean') return { error: 'is_active must be true or false' }; d.is_active = b.is_active; }
  if (has('photo_url')) {
    if (b.photo_url === null || b.photo_url === '') d.photo_url = null;
    else if (typeof b.photo_url === 'string' && b.photo_url.length <= 500 && /^https:\/\/\S+$/.test(b.photo_url)) d.photo_url = b.photo_url;
    else return { error: 'photo_url must be an https URL' };
  }
  return { data: d };
};

adminRouter.get('/mentors', adminAuth, async (req, res) => {
  try { res.json({ mentors: await Mentor.findAll({ order: [['created_at', 'ASC']] }) }); } catch (err) { fail(res, err); }
});

adminRouter.post('/mentors', adminAuth, async (req, res) => {
  try {
    const { error, data } = await parseMentor(req.body, false);
    if (error) return res.status(400).json({ error });
    const mentor = await Mentor.create(data);
    await audit(req, { action: 'mentor.create', target_type: 'mentor', target_id: mentor.id, before: {}, after: mentor.get({ clone: true }) });
    res.status(201).json({ mentor });
  } catch (err) { fail(res, err); }
});

adminRouter.put('/mentors/:id', adminAuth, async (req, res) => {
  try {
    const mentor = await Mentor.findByPk(req.params.id);
    if (!mentor) return res.status(404).json({ error: 'Not found' });
    const { error, data } = await parseMentor(req.body, true);
    if (error) return res.status(400).json({ error });
    const before = mentor.get({ clone: true });
    await mentor.update(data);
    await audit(req, { action: 'mentor.update', target_type: 'mentor', target_id: mentor.id, before, after: mentor.get({ clone: true }) });
    res.json({ mentor });
  } catch (err) { fail(res, err); }
});

// ?status=pending to see only what needs an answer. Includes the student's
// email so the founder can reach them off-platform — admin-only, never sent to
// a student.
adminRouter.get('/mentor-requests', adminAuth, async (req, res) => {
  try {
    const where = STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
    const rows = await MentorRequest.findAll({
      where, order: [['created_at', 'DESC']], limit: 200,
      include: [{ model: User, attributes: ['id', 'name', 'email'] }, { model: Mentor, attributes: ['id', 'name'] }],
    });
    res.json({ requests: rows.map(r => ({ id: r.id, status: r.status, message: r.message, admin_note: r.admin_note, created_at: r.created_at, updated_at: r.updated_at, student: r.User ? { id: r.User.id, name: r.User.name, email: r.User.email } : null, mentor: r.Mentor ? { id: r.Mentor.id, name: r.Mentor.name } : null })) });
  } catch (err) { fail(res, err); }
});

// What the student is told. admin_note is NOT in here: it is private. If the
// founder wants to say something specific (a time, an email to expect) he
// passes `message_to_student`, which goes into the notification only.
const STATUS_COPY = {
  accepted: (m) => ({ title: 'Mentor request accepted', body: `Your request to ${m} was accepted.` }),
  declined: (m) => ({ title: 'Mentor request update', body: `Your request to ${m} could not be taken up this time.` }),
  completed: (m) => ({ title: 'Mentor request closed', body: `Your request to ${m} has been marked complete.` }),
};

adminRouter.put('/mentor-requests/:id', adminAuth, async (req, res) => {
  try {
    const request = await MentorRequest.findByPk(req.params.id, { include: [{ model: Mentor, attributes: ['id', 'name'] }] });
    if (!request) return res.status(404).json({ error: 'Not found' });
    const { status, admin_note, message_to_student } = req.body || {};
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: `status must be one of ${STATUSES.join(', ')}` });
    if (admin_note !== undefined && (typeof admin_note !== 'string' || admin_note.length > 2000)) return res.status(400).json({ error: 'admin_note: max 2000 chars' });
    if (message_to_student !== undefined && (typeof message_to_student !== 'string' || message_to_student.length > 300)) return res.status(400).json({ error: 'message_to_student: max 300 chars' });

    const changed = status !== undefined && status !== request.status;
    const patch = {};
    if (admin_note !== undefined) patch.admin_note = admin_note.trim() || null;
    if (changed) {
      patch.status = status;
      // Frees the (student, mentor) slot the moment the request is answered, and
      // re-takes it if the founder puts it back to pending.
      patch.pending_key = status === 'pending' ? `${request.user_id}:${request.mentor_id}` : null;
    }
    const before = { status: request.status, admin_note: request.admin_note };
    try { await request.update(patch); } catch (err) {
      if (err instanceof UniqueConstraintError) return res.status(409).json({ error: 'That student already has another pending request with this mentor.' });
      throw err;
    }

    await audit(req, { action: 'mentor_request.update', target_type: 'mentor_request', target_id: request.id, before, after: { status: request.status, admin_note: request.admin_note } });   // the note itself is never stored
    let notified = false;
    if (changed && status !== 'pending') {
      const copy = STATUS_COPY[status](request.Mentor?.name || 'the mentor');
      const extra = typeof message_to_student === 'string' && message_to_student.trim() ? ` ${message_to_student.trim()}` : '';
      try {
        // Type 'system' on purpose: notifications.type is an ENUM and production
        // (DB_SYNC=none) cannot take a new value without a migration. The id
        // rides in metadata; the app routes on it (config.js).
        await notify({ user_id: request.user_id, type: 'system', title: copy.title, body: copy.body + extra, metadata: { mentor_request_id: request.id } });
        notified = true;
      } catch (err) { console.error('[mentors] student notify failed:', err.message); }
    }
    res.json({ request: { id: request.id, status: request.status, admin_note: request.admin_note, updated_at: request.updated_at }, notified });
  } catch (err) { fail(res, err); }
});

module.exports = { mentorRouter: router, mentorAdminRouter: adminRouter };
