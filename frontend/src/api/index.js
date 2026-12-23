import axios from 'axios';
import toast from 'react-hot-toast';
import { isPublicPath } from '../publicPaths';
import { authStorage } from '../lib/authStorage';
import { singleFlight } from '../lib/singleFlight';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// 2 minutes: exam generation runs several AI calls in parallel (~25s typical),
// and a retried chunk can push past a 60s ceiling.
const api = axios.create({ baseURL: API_BASE, timeout: 120000 });

// Attach token to every request
api.interceptors.request.use(config => {
  const token = authStorage.getAccess();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// One /refresh at a time: a page that fires several requests at once gets several 401s, and each used to post the same stored refresh token.
// The server rotates that token, so parallel refreshes raced each other for it. Everyone now awaits the same promise; it is cleared when it settles.
const refreshTokens = singleFlight(async (refresh) => {
  const { data } = await axios.post(`${API_BASE}/auth/refresh`, { refresh_token: refresh }, { timeout: 15000 }); // not the 120 s of the main client: a hung refresh must not freeze every waiting request
  authStorage.rotateTokens(data.tokens.access, data.tokens.refresh); // same store the session is in (session vs remembered)
  return data.tokens.access;
});

// Auto-refresh token on 401
api.interceptors.response.use(
  res => res,
  async err => {
    const original = err.config;

    // Rate limited — say so, otherwise every call just looks broken
    if (err.response?.status === 429) {
      // A throttled background autosave must not interrupt a candidate
      // mid-question — the local copy already has their answers.
      // A screen that has its own 429 handling must not also get the generic
      // toast on top of it. /start answers 429 when rate limited — an
      // explainable state with its own full-screen message — and a throttled
      // autosave must never interrupt a candidate mid-question.
      const url = err.config?.url || '';
      // The olympiad spec (a Retry banner on the Create screen) and the question report (its own toast,
      // including the 3-per-test cap) handle their own 429.
      const handledLocally = /\/progress$/.test(url) || /\/start$/.test(url) || /olympiad\/spec/.test(url) || /\/flag$/.test(url) || err.response?.data?.reason;
      if (!handledLocally) {
        toast.error('Too many requests. Please try again in a little while.', { id: 'rate-limit' });
      }
      return Promise.reject(err);
    }

    // A wrong password on account deletion is an answer, not an expired session: refreshing and
    // replaying it would spend a second password attempt. Only that exact reason is exempt; the auth
    // middleware's own 401s never carry a reason (backend/middleware/auth.js).
    if (err.response?.status === 401 && !original._retry && err.response?.data?.reason !== 'wrong_password') {
      original._retry = true;
      const refresh = authStorage.getRefresh();

      // No refresh token means we were never signed in on this device. Let the
      // route guard show the login screen — wiping storage and hard-redirecting
      // here logged people out mid-session whenever a background poll raced a
      // token write.
      if (!refresh) return Promise.reject(err);

      try {
        const access = await refreshTokens(refresh); // concurrent 401s share one /refresh
        original.headers.Authorization = `Bearer ${access}`;
        return api(original);
      } catch (e) {
        // Storage already holds a newer pair than the one that failed (change-password, or another tab rotated it while we waited): this session is
        // alive. Do not wipe it; replay once with what is stored (_retry is already set, so a second 401 cannot loop).
        const now = authStorage.getRefresh();
        if (now && now !== refresh) { original.headers.Authorization = `Bearer ${authStorage.getAccess()}`; return api(original); }
        // Only the auth keys — localStorage.clear() also threw away the theme
        authStorage.clear();
        // As logout() does, the open-attempt marker must not go to the next person on this device — but only when the server
        // really rejected the session (401); a network error, timeout or 5xx keeps it so the next cold start can still finish the test.
        if (e?.response?.status === 401) { localStorage.removeItem('pp_active_exam'); localStorage.removeItem('pp_exam_open'); }
        if (!isPublicPath(window.location.pathname)) {
          // replace, not assign: assigning leaves the page that just lost its session as the Back target.
          // The page they were on rides along as ?next= (Login validates it), so re-signing-in lands back there.
          const here = window.location.pathname + window.location.search;
          window.location.replace(here === '/' || window.location.pathname === '/dashboard' ? '/login' : `/login?next=${encodeURIComponent(here)}`);
        }
      }
    }
    return Promise.reject(err);
  }
);

// Auth
export const authAPI = {
  register: d => api.post('/auth/register', d),
  login: d => api.post('/auth/login', d),
  // referral_code and target_exams are optional and only matter when the Google account is new (the Register page sends them).
  google: (credential, referral_code, target_exams) => api.post('/auth/google', { credential, ...(referral_code ? { referral_code } : {}), ...(Array.isArray(target_exams) && target_exams.length ? { target_exams } : {}) }),
  verifyEmail: d => api.post('/auth/verify-email', d),
  resendOTP: d => api.post('/auth/resend-otp', d),
  logout: () => api.post('/auth/logout'),
  forgotPassword: d => api.post('/auth/forgot-password', d),
  resetPassword: d => api.post('/auth/reset-password', d),
  me: () => api.get('/auth/me'),
  // 200 { message, tokens: { access, refresh } } (replace the stored tokens: every other device is signed out) / 400 { reason: 'same_password' | 'google_account' } / 401 { reason: 'wrong_password' } / 429 { reason: 'change_password_rate_limited' }
  changePassword: (current_password, new_password) => api.put('/auth/change-password', { current_password, new_password }),
};

// User
export const userAPI = {
  profile: () => api.get('/user/profile'),
  updateProfile: d => api.put('/user/profile', d),
  dashboard: () => api.get('/user/dashboard'),
  notifications: () => api.get('/user/notifications'),
  markRead: id => api.put(`/user/notifications/${id}/read`),
  markAllRead: () => api.put('/user/notifications/all/read'),
  stats: () => api.get('/user/stats'),
  // Practise your mistakes: { questions, total_wrong, matching, topics, scanned }. params: limit (1..20), topic, exclude (comma-separated keys). Read-only, no AI.
  mistakes: (params) => api.get('/user/mistakes', { params }),
  // Android push registration — see src/native.js. Idempotent upsert on the
  // backend, keyed by token, so re-registering the same device is harmless.
  registerDevice: token => api.post('/user/device-token', { token, platform: 'android' }),
  unregisterDevice: token => api.delete('/user/device-token', { data: { token } }),
  // 200 { deleted, already?, retained, note } / 400 / 401 { reason: 'wrong_password' } / 403 { reason: 'not_student' } / 429 { reason: 'delete_rate_limited' }
  deleteAccount: password => api.delete('/user/account', { data: { password } }),
};

// Exams
export const examAPI = {
  categories: () => api.get('/exams/categories'),
  schedule: d => api.post('/exams/schedule', d),
  scheduled: () => api.get('/exams/scheduled'),
  deleteScheduled: id => api.delete(`/exams/scheduled/${id}`),
  // A real-size paper is 6-23 provider calls and the server allows it up to 8 minutes (routes/exams.js GENERATION_TIMEOUT_MAX_MS), so the default
  // 120s would abort a healthy request. If it still aborts (a proxy in the middle), the retry is safe: it picks the paper up, never builds a second.
  // defer: true -> body { defer_paper: true }: the server generates and charges as ever but returns the attempt meta and an outline, not the questions; begin() delivers the paper and starts the exam clock.
  start: (id, opts) => api.post(`/exams/${id}/start`, opts?.defer ? { defer_paper: true } : null, { timeout: 9 * 60 * 1000 }),
  begin: id => api.post(`/exams/attempts/${id}/begin`),
  submit: (id, d) => api.post(`/exams/attempts/${id}/submit`, d),
  // Autosave during an exam. Best-effort and deliberately quiet — a failed save
  // must never interrupt the candidate.
  // Cold start: finish the caller's left-open test with its saved answers (no resume). Body: { attempt_id? }. 200 { abandoned, attempt_ids } or a no-op.
  abandon: (d) => api.post('/exams/active/abandon', d || {}, { timeout: 15000 }),
  progress: (id, d) => api.patch(`/exams/attempts/${id}/progress`, d, { timeout: 10000 }),
  results: id => api.get(`/exams/attempts/${id}/results`),
  analyze: id => api.post(`/exams/attempts/${id}/analyze`),
  translate: id => api.post(`/exams/attempts/${id}/translate`),
  attempts: (params) => api.get('/exams/attempts', { params }),
  // School Olympiads: these exist only while the backend flag is on. The spec is the one
  // source of the pattern line and of whether Start may be offered (olympiad-design §6.2).
  olympiadSpec: (params) => api.get('/exams/olympiad/spec', { params }),
  // 201 flagged / 409 already flagged / 429 { reason: 'flag_cap' } / 403 before submit.
  flag: (id, d) => api.post(`/exams/attempts/${id}/flag`, d),
};

// Payments
export const paymentAPI = {
  plans: () => api.get('/payments/plans'),
  createOrder: d => api.post('/payments/create-order', d),
  verify: d => api.post('/payments/verify', d),
  mockComplete: d => api.post('/payments/mock-complete', d),
  history: () => api.get('/payments/history'),
  invoice: id => api.get(`/payments/invoice/${id}`),
};

// Contests
export const contestAPI = {
  list: () => api.get('/contests'),
  get: id => api.get(`/contests/${id}`),
  leaderboard: id => api.get(`/contests/${id}/leaderboard`),
  history: () => api.get('/contests/my/history'),
};

// Rankings — a rank among RankDesk students only, never a real-exam rank.
export const rankingsAPI = {
  list: (params) => api.get('/rankings', { params }),
  summary: () => api.get('/rankings/summary'),
  states: () => api.get('/rankings/states'),
};

// Mentors — see docs/mentorship.md. The flag is server-side: while it is off,
// list() is empty and request() answers 403.
export const mentorAPI = {
  list: (params) => api.get('/mentors', { params }),
  mine: () => api.get('/mentors/requests/mine'),
  request: (id, d) => api.post(`/mentors/${id}/request`, d),
};

// Forum
export const forumAPI = {
  posts: (params) => api.get('/forum/posts', { params }),
  post: id => api.get(`/forum/posts/${id}`),
  createPost: d => api.post('/forum/posts', d),
  reply: (id, d) => api.post(`/forum/posts/${id}/reply`, d),
  votePost: (id, vote) => api.post(`/forum/posts/${id}/vote`, { vote }),
  voteReply: id => api.post(`/forum/replies/${id}/vote`),
  editPost: (id, d) => api.put(`/forum/posts/${id}`, d),
  deletePost: id => api.delete(`/forum/posts/${id}`),
  editReply: (id, d) => api.put(`/forum/replies/${id}`, d),
  deleteReply: id => api.delete(`/forum/replies/${id}`),
};

// Study
export const studyAPI = {
  notes: (params) => api.get('/study/notes', { params }),
  note: id => api.get(`/study/notes/${id}`),
  aiNote: d => api.post('/study/ai-note', d),
};

// Tutor
export const tutorAPI = {
  chat: messages => api.post('/tutor/chat', { messages }),
};

// Admin
export const adminAPI = {
  stats: () => api.get('/admin/stats'),
  users: (params) => api.get('/admin/users', { params }),
  updateUser: (id, d) => api.patch(`/admin/users/${id}`, d),
  transactions: (params) => api.get('/admin/transactions', { params }),
  contests: (params) => api.get('/admin/contests', { params }),
  createContest: d => api.post('/admin/contests', d),
  updateContest: (id, d) => api.put(`/admin/contests/${id}`, d),
  broadcast: d => api.post('/admin/notifications/broadcast', d),
  pushStatus: () => api.get('/admin/push/status'),
  pushTest: () => api.post('/admin/push/test'),
  mailStatus: () => api.get('/admin/mail/status'),
  testMail: (template) => api.post('/admin/test-mail', { template }),
  analytics: () => api.get('/admin/analytics'),
  forumPosts: () => api.get('/admin/forum/posts'),
  updateForumPost: (id, d) => api.put(`/admin/forum/posts/${id}`, d),
  audit: (params) => api.get('/admin/audit', { params }),
  apiStats: (params) => api.get('/admin/api-stats', { params }),
};

// Olympiad question bank — the admin side (backend/routes/olympiad.js). These work while the
// student flag is off: the bank is built and reviewed before launch. Errors are { error, reason? }.
//   build   202 { job_id, planned_provider_calls } / 409 build_in_flight / 429 build_cap /
//           503 global_ceiling | no_provider | verifier_unavailable
//   job     { job: { status: running|done|failed, result } } (in server memory: 404 after a restart)
//   update  { question }; 409 { reason: 'open_flags' } on re-approving a suspended question
export const bankAPI = {
  build: d => api.post('/admin/bank/build', d),
  job: id => api.get(`/admin/bank/jobs/${encodeURIComponent(id)}`),
  list: (params) => api.get('/admin/bank', { params }),
  coverage: (params) => api.get('/admin/bank/coverage', { params }),
  // { builds: { cap, used, remaining }, max_per_build, ai_requests, claude_paise, auto_approve, build_rate_per_minute, resets_at }
  budget: () => api.get('/admin/bank/budget'),
  update: (id, d) => api.patch(`/admin/bank/${encodeURIComponent(id)}`, d),
  flags: (params) => api.get('/admin/flags', { params }),
  resolveFlag: (id, status) => api.patch(`/admin/flags/${encodeURIComponent(id)}`, { status }),
};

// A 503 from the deep check still carries the body we want to display, so don't
// let axios throw on it. Falls back to the plain liveness probe on older servers.
export const systemAPI = {
  health: () => api.get('/health/deep', { validateStatus: s => s < 500 || s === 503 })
    .then(r => (r.status === 404 ? api.get('/health') : r)),
};

export default api;
