const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// ── USER ─────────────────────────────────────────────────────────────────────
const User = sequelize.define('User', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(150), allowNull: false, unique: true },
  password_hash: { type: DataTypes.STRING(255), allowNull: true },
  avatar_url: { type: DataTypes.STRING(500), defaultValue: null },
  preferred_language: { type: DataTypes.ENUM('en', 'hi'), defaultValue: 'en' },
  target_exams: { type: DataTypes.JSON, defaultValue: ['jee'] },
  plan_type: { type: DataTypes.ENUM('free', 'starter', 'monthly', 'semester', 'annual', 'elite', 'plus'), defaultValue: 'free' },
  plan_expiry: { type: DataTypes.DATE, defaultValue: null },
  tests_remaining: { type: DataTypes.INTEGER, defaultValue: 5 },
  contest_credits: { type: DataTypes.INTEGER, defaultValue: 1 },
  referral_code: { type: DataTypes.STRING(20), unique: true },
  referred_by: { type: DataTypes.UUID, defaultValue: null },
  is_verified: { type: DataTypes.BOOLEAN, defaultValue: false },
  // Exam generation is allow-listed while AI cost is being controlled.
  // Flip per user: UPDATE users SET test_mode = 1 WHERE email = '...';
  test_mode: { type: DataTypes.BOOLEAN, defaultValue: false },
  otp: { type: DataTypes.STRING(10), defaultValue: null },
  otp_expires: { type: DataTypes.DATE, defaultValue: null },
  role: { type: DataTypes.ENUM('student', 'admin', 'superadmin'), defaultValue: 'student' },
  streak: { type: DataTypes.INTEGER, defaultValue: 0 },
  last_active: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  total_tests: { type: DataTypes.INTEGER, defaultValue: 0 },
  google_id: { type: DataTypes.STRING(100), defaultValue: null }, // legacy, never written; Google sign-in uses google_sub
  // Google account id (the ID token's `sub`) for "Continue with Google" (docs/migrations/2026-10-google-login.sql). Unique; NULL for everyone else.
  google_sub: { type: DataTypes.STRING(64), allowNull: true, unique: true, defaultValue: null },
  refresh_token: { type: DataTypes.TEXT, defaultValue: null },
  reset_token: { type: DataTypes.STRING(100), defaultValue: null },
  reset_token_expires: { type: DataTypes.DATE, defaultValue: null },
  // Rankings (docs/migrations/2026-10-rankings.sql). `state` is one of utils/regions.js,
  // never free text. `rank_hidden`: many users are school children — a hidden user still
  // sees their own rank but never appears in anyone's top list, and does not move anyone
  // else's rank or the N shown to them.
  state: { type: DataTypes.STRING(40), allowNull: true, defaultValue: null },
  rank_hidden: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // Free tests expire: set to registration + 30 days (docs/migrations/2026-10-free-expiry.sql). While it is in the past and no
  // paid plan is active the free balance cannot be spent (exams.js /start). Any purchase sets it to NULL; from then on the whole balance lives and dies with the pack's plan_expiry (utils/packTests.js).
  free_tests_expire_at: { type: DataTypes.DATE, allowNull: true, defaultValue: null },
}, { tableName: 'users' });

// ── EXAM CATEGORY ─────────────────────────────────────────────────────────────
const ExamCategory = sequelize.define('ExamCategory', {
  id: { type: DataTypes.STRING(30), primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  name_hi: { type: DataTypes.STRING(100) },
  icon: { type: DataTypes.STRING(10) },
  color: { type: DataTypes.STRING(20) },
  subject: { type: DataTypes.STRING(50) },
  sections_config: { type: DataTypes.JSON },
  total_questions: { type: DataTypes.INTEGER },
  duration_minutes: { type: DataTypes.INTEGER },
  marking_scheme: { type: DataTypes.JSON },
  is_active: { type: DataTypes.BOOLEAN, defaultValue: true },
}, { tableName: 'exam_categories' });

// ── SCHEDULED EXAM ────────────────────────────────────────────────────────────
const ScheduledExam = sequelize.define('ScheduledExam', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  exam_category_id: { type: DataTypes.STRING(30), allowNull: false },
  difficulty: { type: DataTypes.ENUM('Easy', 'Medium', 'Hard', 'AI-Based'), defaultValue: 'Medium' },
  num_questions: { type: DataTypes.INTEGER, defaultValue: 0 },
  language: { type: DataTypes.ENUM('en', 'hi'), defaultValue: 'en' },
  // Olympiad only (docs/olympiad-design.md §5.3); NULL for every other exam.
  class_level: { type: DataTypes.TINYINT, allowNull: true },
  paper_variant: { type: DataTypes.STRING(30), allowNull: true },
  scheduled_at: { type: DataTypes.DATE, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'generating', 'active', 'completed', 'expired'), defaultValue: 'pending' },
  generated_at: { type: DataTypes.DATE, defaultValue: null },
  expires_at: { type: DataTypes.DATE, defaultValue: null },
}, { tableName: 'scheduled_exams' });

// ── GENERATED EXAM ────────────────────────────────────────────────────────────
const GeneratedExam = sequelize.define('GeneratedExam', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  scheduled_exam_id: { type: DataTypes.UUID, allowNull: false },
  exam_data: { type: DataTypes.JSON, allowNull: false },
  total_marks: { type: DataTypes.INTEGER },
  total_questions: { type: DataTypes.INTEGER },
  // 'ai' = live-generated, 'bank' = assembled from approved question_bank rows
  source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ai' },
}, { tableName: 'generated_exams' });

// ── EXAM ATTEMPT ──────────────────────────────────────────────────────────────
const ExamAttempt = sequelize.define('ExamAttempt', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  generated_exam_id: { type: DataTypes.UUID, allowNull: false },
  exam_category_id: { type: DataTypes.STRING(30) },
  exam_name: { type: DataTypes.STRING(100) },
  difficulty: { type: DataTypes.STRING(20) },
  class_level: { type: DataTypes.TINYINT, allowNull: true },
  paper_variant: { type: DataTypes.STRING(30), allowNull: true },
  started_at: { type: DataTypes.DATE },
  opened_at: { type: DataTypes.DATE, allowNull: true, defaultValue: null },   // first delivery of the paper; the exam clock. NULL = never delivered = no deadline (docs/migrations/2026-11-exam-opened-at.sql)
  submitted_at: { type: DataTypes.DATE },
  answers: { type: DataTypes.JSON },
  score: { type: DataTypes.FLOAT, defaultValue: 0 },
  max_score: { type: DataTypes.FLOAT },
  percentage: { type: DataTypes.FLOAT, defaultValue: 0 },
  total_questions: { type: DataTypes.INTEGER },
  answered_questions: { type: DataTypes.INTEGER, defaultValue: 0 },
  correct_count: { type: DataTypes.INTEGER, defaultValue: 0 },
  wrong_count: { type: DataTypes.INTEGER, defaultValue: 0 },
  skipped_count: { type: DataTypes.INTEGER, defaultValue: 0 },
  time_taken_seconds: { type: DataTypes.INTEGER },
  status: { type: DataTypes.ENUM('in_progress', 'submitted', 'timed_out'), defaultValue: 'in_progress' },
  ai_analysis: { type: DataTypes.JSON, defaultValue: null },
  tab_switches: { type: DataTypes.INTEGER, defaultValue: 0 },
}, {
  tableName: 'exam_attempts',
  // The rankings query is GROUP BY user over (exam_category_id, status = 'submitted').
  indexes: [{ name: 'ix_exam_attempts_exam_status', fields: ['exam_category_id', 'status'] }],
});

// ── CONTEST ───────────────────────────────────────────────────────────────────
const Contest = sequelize.define('Contest', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  title: { type: DataTypes.STRING(200), allowNull: false },
  exam_category_id: { type: DataTypes.STRING(30) },
  scheduled_at: { type: DataTypes.DATE },
  duration_minutes: { type: DataTypes.INTEGER, defaultValue: 60 },
  enrollment_fee: { type: DataTypes.INTEGER, defaultValue: 11 },
  status: { type: DataTypes.ENUM('upcoming', 'registration_open', 'live', 'completed', 'cancelled'), defaultValue: 'upcoming' },
  max_participants: { type: DataTypes.INTEGER, defaultValue: 10000 },
  generated_exam_id: { type: DataTypes.UUID, defaultValue: null },
  prize_description: { type: DataTypes.JSON },
  results_published: { type: DataTypes.BOOLEAN, defaultValue: false },
}, { tableName: 'contests' });

// ── CONTEST ENROLLMENT ────────────────────────────────────────────────────────
const ContestEnrollment = sequelize.define('ContestEnrollment', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  contest_id: { type: DataTypes.UUID, allowNull: false },
  user_id: { type: DataTypes.UUID, allowNull: false },
  payment_id: { type: DataTypes.STRING(100) },
  attempt_id: { type: DataTypes.UUID, defaultValue: null },
  rank: { type: DataTypes.INTEGER, defaultValue: null },
  score: { type: DataTypes.FLOAT, defaultValue: null },
}, { tableName: 'contest_enrollments' });

// ── SUBSCRIPTION ──────────────────────────────────────────────────────────────
const Subscription = sequelize.define('Subscription', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  plan_type: { type: DataTypes.STRING(30) },
  razorpay_subscription_id: { type: DataTypes.STRING(100), defaultValue: null },
  starts_at: { type: DataTypes.DATE },
  expires_at: { type: DataTypes.DATE },
  tests_included: { type: DataTypes.INTEGER },
  tests_used: { type: DataTypes.INTEGER, defaultValue: 0 },
  status: { type: DataTypes.ENUM('active', 'expired', 'cancelled'), defaultValue: 'active' },
  amount_paid: { type: DataTypes.FLOAT },
}, { tableName: 'subscriptions' });

// ── TRANSACTION ───────────────────────────────────────────────────────────────
const Transaction = sequelize.define('Transaction', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  razorpay_order_id: { type: DataTypes.STRING(100) },
  razorpay_payment_id: { type: DataTypes.STRING(100) },
  amount: { type: DataTypes.FLOAT, allowNull: false },
  amount_with_gst: { type: DataTypes.FLOAT },
  currency: { type: DataTypes.STRING(10), defaultValue: 'INR' },
  type: { type: DataTypes.ENUM('plan_purchase', 'contest_enrollment', 'test_pack'), defaultValue: 'plan_purchase' },
  status: { type: DataTypes.ENUM('pending', 'success', 'failed', 'refunded'), defaultValue: 'pending' },
  metadata: { type: DataTypes.JSON },
  invoice_number: { type: DataTypes.STRING(50) },
}, { tableName: 'transactions' });

// ── REFERRAL ──────────────────────────────────────────────────────────────────
const Referral = sequelize.define('Referral', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  referrer_id: { type: DataTypes.UUID, allowNull: false },
  referee_id: { type: DataTypes.UUID, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'completed'), defaultValue: 'pending' },
  bonus_credited_at: { type: DataTypes.DATE, defaultValue: null },
}, { tableName: 'referrals' });

// ── STUDY NOTE ────────────────────────────────────────────────────────────────
const StudyNote = sequelize.define('StudyNote', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  exam_category_id: { type: DataTypes.STRING(30) },
  subject: { type: DataTypes.STRING(100) },
  topic: { type: DataTypes.STRING(200), allowNull: false },
  content: { type: DataTypes.JSON },
  language: { type: DataTypes.ENUM('en', 'hi', 'both'), defaultValue: 'en' },
  type: { type: DataTypes.ENUM('ai_generated', 'manual', 'pyq'), defaultValue: 'ai_generated' },
  is_public: { type: DataTypes.BOOLEAN, defaultValue: true },
  created_by: { type: DataTypes.UUID },
  views: { type: DataTypes.INTEGER, defaultValue: 0 },
}, { tableName: 'study_notes' });

// ── FORUM POST ────────────────────────────────────────────────────────────────
const ForumPost = sequelize.define('ForumPost', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  exam_category_id: { type: DataTypes.STRING(30) },
  title: { type: DataTypes.STRING(300), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  upvotes: { type: DataTypes.INTEGER, defaultValue: 0 },
  downvotes: { type: DataTypes.INTEGER, defaultValue: 0 },
  reply_count: { type: DataTypes.INTEGER, defaultValue: 0 },
  is_pinned: { type: DataTypes.BOOLEAN, defaultValue: false },
  status: { type: DataTypes.ENUM('active', 'removed', 'flagged'), defaultValue: 'active' },
  tags: { type: DataTypes.JSON, defaultValue: [] },
}, { tableName: 'forum_posts' });

// ── FORUM REPLY ───────────────────────────────────────────────────────────────
const ForumReply = sequelize.define('ForumReply', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  post_id: { type: DataTypes.UUID, allowNull: false },
  user_id: { type: DataTypes.UUID, allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  upvotes: { type: DataTypes.INTEGER, defaultValue: 0 },
  is_accepted: { type: DataTypes.BOOLEAN, defaultValue: false },
  status: { type: DataTypes.ENUM('active', 'removed'), defaultValue: 'active' },
}, { tableName: 'forum_replies' });

// ── NOTIFICATION ──────────────────────────────────────────────────────────────
const Notification = sequelize.define('Notification', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  type: { type: DataTypes.ENUM('exam_reminder', 'result_ready', 'contest_result', 'plan_expiry', 'referral_bonus', 'badge_earned', 'system', 'exam_ready', 'test_unfinished'), defaultValue: 'system' },
  title: { type: DataTypes.STRING(200) },
  body: { type: DataTypes.TEXT },
  is_read: { type: DataTypes.BOOLEAN, defaultValue: false },
  metadata: { type: DataTypes.JSON, defaultValue: {} },
}, { tableName: 'notifications' });

// ── USER BADGE ────────────────────────────────────────────────────────────────
const UserBadge = sequelize.define('UserBadge', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  badge_type: { type: DataTypes.ENUM('topper', 'helper', 'consistent', 'ambassador', 'speedster', 'perfectionist'), allowNull: false },
}, { tableName: 'user_badges' });

// ── QUESTION CACHE ────────────────────────────────────────────────────────────
const QuestionCache = sequelize.define('QuestionCache', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  cache_key: { type: DataTypes.STRING(255), allowNull: false, unique: true },
  exam_data: { type: DataTypes.JSON, allowNull: false },
  hit_count: { type: DataTypes.INTEGER, defaultValue: 0 },
  expires_at: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'question_cache' });

// ── APP SETTING ───────────────────────────────────────────────────────────────
// Runtime flags the founder flips with one SQL statement, no redeploy. Read
// through utils/settings.js, which caches for 60s and fails closed.
//
//   UPDATE app_settings SET value = 'true' WHERE `key` = 'contests_enabled';
const AppSetting = sequelize.define('AppSetting', {
  key: { type: DataTypes.STRING(64), primaryKey: true },
  value: { type: DataTypes.STRING(255), allowNull: false },
}, { tableName: 'app_settings' });

// ── DEVICE TOKEN ──────────────────────────────────────────────────────────────
// One row per registered device. A token belongs to exactly one user — a
// re-register under a different user (shared phone) MOVES the row rather than
// duplicating it, enforced by the unique index on `token` plus upsert-by-token
// in routes/misc.js.
//
// `token` is VARCHAR(4096) because the registration endpoint accepts tokens up
// to that length, but a full-column UNIQUE index that wide doesn't fit under
// InnoDB/TiDB's ~3072-byte index key limit (worse under utf8mb4's 4 bytes/char).
// The unique index below is a 191-char PREFIX index (191*4 = 764 bytes, safely
// under the limit) — see the raw CREATE TABLE in the push-backend PR summary.
// Real FCM tokens are far shorter than 191 chars, so this is unique in practice.
const DeviceToken = sequelize.define('DeviceToken', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  token: { type: DataTypes.STRING(4096), allowNull: false },
  platform: { type: DataTypes.ENUM('android', 'ios', 'web'), allowNull: false, defaultValue: 'android' },
  last_seen_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
}, {
  tableName: 'device_tokens',
  indexes: [
    { unique: true, name: 'uq_device_tokens_token', fields: [{ attribute: 'token', length: 191 }] },
    { name: 'ix_device_tokens_user', fields: ['user_id'] },
  ],
});

// ── QUESTION BANK ─────────────────────────────────────────────────────────────
// Human-reviewed olympiad questions (docs/olympiad-design.md §5.1). THE RULE:
// a row is served to a student only while review_status = 'approved'. AI writes
// drafts offline; an admin approving one is the only thing that makes it servable.
const QuestionBank = sequelize.define('QuestionBank', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  series_id: { type: DataTypes.STRING(30), allowNull: false },
  class_level: { type: DataTypes.TINYINT, allowNull: false },
  variant: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'level1' },
  section_name: { type: DataTypes.STRING(80), allowNull: false },
  language: { type: DataTypes.STRING(5), allowNull: false, defaultValue: 'en' },
  q_type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'MCQ' },
  topic: { type: DataTypes.STRING(120), defaultValue: null },
  question: { type: DataTypes.TEXT, allowNull: false },
  question_hi: { type: DataTypes.TEXT, defaultValue: null },
  options: { type: DataTypes.JSON, defaultValue: null },
  options_hi: { type: DataTypes.JSON, defaultValue: null },
  correct: { type: DataTypes.STRING(16), allowNull: false },
  solution: { type: DataTypes.TEXT, defaultValue: null },
  solution_hi: { type: DataTypes.TEXT, defaultValue: null },
  marks: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 1 },
  // Signed, like marking_scheme.wrong: 0 or a negative number. The scoring loop does score += q.negative.
  negative: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
  review_status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'draft' }, // draft|approved|rejected|suspended
  reviewed_by: { type: DataTypes.UUID, defaultValue: null },
  reviewed_at: { type: DataTypes.DATE, defaultValue: null },
  reject_reason: { type: DataTypes.STRING(255), defaultValue: null },
  source_model: { type: DataTypes.STRING(50), defaultValue: null },
  verifier_ok: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  content_hash: { type: DataTypes.STRING(64), allowNull: false },
  times_served: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  flag_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, {
  tableName: 'question_bank',
  indexes: [
    { unique: true, name: 'uq_bank_hash', fields: ['content_hash'] },
    { name: 'ix_bank_pick', fields: ['series_id', 'class_level', 'variant', 'section_name', 'review_status', 'language'] },
    { name: 'ix_bank_review', fields: ['series_id', 'class_level', 'review_status'] },
  ],
});

// ── QUESTION FLAG ─────────────────────────────────────────────────────────────
// One flag per (question, user) — the unique index is what stops one annoyed
// user suspending a good question alone.
const QuestionFlag = sequelize.define('QuestionFlag', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  bank_question_id: { type: DataTypes.UUID, allowNull: false },
  user_id: { type: DataTypes.UUID, allowNull: false },
  attempt_id: { type: DataTypes.UUID, defaultValue: null },
  reason: { type: DataTypes.STRING(30), allowNull: false },
  note: { type: DataTypes.STRING(500), defaultValue: null },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' }, // open|upheld|dismissed
}, {
  tableName: 'question_flags',
  indexes: [
    { unique: true, name: 'uq_flag_once', fields: ['bank_question_id', 'user_id'] },
    { name: 'ix_flag_open', fields: ['status', 'created_at'] },
  ],
});

// ── FORUM VOTE ────────────────────────────────────────────────────────────────
const ForumVote = sequelize.define('ForumVote', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  target_id: { type: DataTypes.UUID, allowNull: false },
  target_type: { type: DataTypes.ENUM('post', 'reply'), allowNull: false },
  vote: { type: DataTypes.ENUM('up', 'down'), allowNull: false },
}, { tableName: 'forum_votes' });

// ── MENTOR ────────────────────────────────────────────────────────────────────
// A real person the founder has agreed to list. Every field is written by the
// founder via /api/admin/mentors; nothing here is generated or seeded.
// `experience` is free text the admin is responsible for (e.g. "AIR 412 JEE
// 2021") — the platform does not verify it. Production runs DB_SYNC=none, so the
// DDL lives in docs/migrations/2026-10-mentorship.sql. Guide: docs/mentorship.md.
const Mentor = sequelize.define('Mentor', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  headline: { type: DataTypes.STRING(160), defaultValue: '' },
  bio: { type: DataTypes.TEXT },
  exams: { type: DataTypes.JSON, defaultValue: [] },
  languages: { type: DataTypes.JSON, defaultValue: [] },
  experience: { type: DataTypes.STRING(200), defaultValue: '' },
  is_active: { type: DataTypes.BOOLEAN, defaultValue: true },
  photo_url: { type: DataTypes.STRING(500), defaultValue: null },
}, { tableName: 'mentors' });

// ── MENTOR REQUEST ────────────────────────────────────────────────────────────
// A message from a student to the founder about one mentor. No payment, no
// session — the founder arranges anything off-platform. `admin_note` is private
// to admins and is never returned to a student.
//
// `pending_key` is the DB-level guard against a double-tap: it holds
// "<user_id>:<mentor_id>" while the request is pending and NULL afterwards, and
// is UNIQUE, so a second pending request for the same pair cannot exist even
// under a race (MySQL/TiDB have no partial unique index; NULLs never collide).
const MentorRequest = sequelize.define('MentorRequest', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  user_id: { type: DataTypes.UUID, allowNull: false },
  mentor_id: { type: DataTypes.UUID, allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.ENUM('pending', 'accepted', 'declined', 'completed'), allowNull: false, defaultValue: 'pending' },
  admin_note: { type: DataTypes.TEXT, defaultValue: null },
  pending_key: { type: DataTypes.STRING(80), defaultValue: null },
}, {
  tableName: 'mentor_requests',
  indexes: [
    { unique: true, name: 'uq_mentor_requests_pending', fields: ['pending_key'] },
    { name: 'ix_mentor_requests_user', fields: ['user_id'] },
    { name: 'ix_mentor_requests_status', fields: ['status'] },
  ],
});

// ── ASSOCIATIONS ──────────────────────────────────────────────────────────────
User.hasMany(ScheduledExam, { foreignKey: 'user_id' });
ScheduledExam.belongsTo(User, { foreignKey: 'user_id' });
ScheduledExam.hasOne(GeneratedExam, { foreignKey: 'scheduled_exam_id' });
GeneratedExam.belongsTo(ScheduledExam, { foreignKey: 'scheduled_exam_id' });
User.hasMany(ExamAttempt, { foreignKey: 'user_id' });
ExamAttempt.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(ContestEnrollment, { foreignKey: 'user_id' });
Contest.hasMany(ContestEnrollment, { foreignKey: 'contest_id' });
ContestEnrollment.belongsTo(Contest, { foreignKey: 'contest_id' });
ContestEnrollment.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(Transaction, { foreignKey: 'user_id' });
Transaction.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(Referral, { foreignKey: 'referrer_id', as: 'referrals_given' });
Referral.belongsTo(User, { as: 'referrer', foreignKey: 'referrer_id' });
Referral.belongsTo(User, { as: 'referee', foreignKey: 'referee_id' });
User.hasMany(Notification, { foreignKey: 'user_id' });
User.hasMany(ForumPost, { foreignKey: 'user_id' });
ForumPost.belongsTo(User, { foreignKey: 'user_id' });
ForumPost.hasMany(ForumReply, { foreignKey: 'post_id' });
ForumReply.belongsTo(ForumPost, { foreignKey: 'post_id' });
ForumReply.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(UserBadge, { foreignKey: 'user_id' });
User.hasMany(Subscription, { foreignKey: 'user_id' });
User.hasMany(DeviceToken, { foreignKey: 'user_id' });
DeviceToken.belongsTo(User, { foreignKey: 'user_id' });
// constraints:false — no DB foreign keys, matching docs/migrations/2026-10-mentorship.sql.
MentorRequest.belongsTo(User, { foreignKey: 'user_id', constraints: false });
MentorRequest.belongsTo(Mentor, { foreignKey: 'mentor_id', constraints: false });

// Daily counters behind the quota system — one row per (scope, metric, day),
// where scope is 'global' or a user id. See utils/quota.js.
const UsageCounter = sequelize.define('UsageCounter', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  scope: { type: DataTypes.STRING(64), allowNull: false },
  metric: { type: DataTypes.STRING(32), allowNull: false },
  day: { type: DataTypes.DATEONLY, allowNull: false },
  count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, {
  tableName: 'usage_counters',
  indexes: [{ unique: true, fields: ['scope', 'metric', 'day'] }],
});

// ── ADMIN AUDIT LOG ───────────────────────────────────────────────────────────
// Append-only record of admin writes (docs/admin-portal.md §5). Ids and field-level before/after only, never names,
// emails, tokens or message bodies. No updated_at (the table has none). Table: docs/migrations/2026-10-admin-audit.sql,
// applied BEFORE this code is deployed; user PATCH fails closed without it. The hooks make an accidental update or
// delete through the model throw; nothing in the API updates or deletes a row.
const AdminAuditLog = sequelize.define('AdminAuditLog', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  actor_id: { type: DataTypes.UUID, allowNull: false },
  actor_role: { type: DataTypes.STRING(20), allowNull: false },
  action: { type: DataTypes.STRING(48), allowNull: false },
  target_type: { type: DataTypes.STRING(32), allowNull: false },
  target_id: { type: DataTypes.STRING(64), defaultValue: null },
  changes: { type: DataTypes.JSON, defaultValue: null },
  reason: { type: DataTypes.STRING(255), defaultValue: null },
  created_at: { type: DataTypes.DATE(3), allowNull: false, defaultValue: DataTypes.NOW },
}, {
  tableName: 'admin_audit_log',
  updatedAt: false,
  indexes: [
    { name: 'ix_audit_created', fields: ['created_at'] },
    { name: 'ix_audit_actor', fields: ['actor_id', 'created_at'] },
    { name: 'ix_audit_target', fields: ['target_type', 'target_id'] },
  ],
  // Guards against accidental edits through the model. NOT a hard guarantee: { hooks: false }, raw queries and Model.increment skip hooks,
  // so the real protection is a DB user without UPDATE/DELETE on this table.
  hooks: (() => { const no = () => { throw new Error('admin_audit_log is append-only'); }; return { beforeUpdate: no, beforeSave: (r) => { if (!r.isNewRecord) no(); }, beforeDestroy: no, beforeBulkUpdate: no, beforeBulkDestroy: no, beforeUpsert: no, beforeBulkCreate: (_rows, o) => { if (o && o.updateOnDuplicate) no(); } }; })(),
});

// ── API METRICS ───────────────────────────────────────────────────────────────
// Hourly per-route counters (docs/migrations/2026-10-api-metrics.sql). Written ONLY by middleware/apiMetrics.js with a raw additive
// upsert and read by utils/apiStats.js; the model exists so the SQLite test harness (sync) creates the table. Route template only, no user data.
const ApiMetricHourly = sequelize.define('ApiMetricHourly', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  hour_start: { type: DataTypes.DATE, allowNull: false },
  method: { type: DataTypes.STRING(10), allowNull: false },
  route: { type: DataTypes.STRING(191), allowNull: false },
  status: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: false },
  count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  total_ms: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
  max_ms: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_lt100: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_lt300: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_lt1000: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_lt3000: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_lt10000: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  b_ge10000: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
}, { tableName: 'api_metrics_hourly', timestamps: false, indexes: [{ name: 'uq_apim_bucket', unique: true, fields: ['hour_start', 'method', 'route', 'status'] }, { name: 'ix_apim_hour', fields: ['hour_start'] }] });

module.exports = {
  sequelize, User, ExamCategory, ScheduledExam, GeneratedExam,
  ExamAttempt, Contest, ContestEnrollment, Subscription, Transaction,
  Referral, StudyNote, ForumPost, ForumReply, Notification, UserBadge, ForumVote, QuestionCache,
  UsageCounter,
  AppSetting,
  DeviceToken,
  Mentor, MentorRequest,
  QuestionBank, QuestionFlag,
  AdminAuditLog, ApiMetricHourly };
