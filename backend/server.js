require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 5000;

// Render/Koyeb terminate TLS at their proxy. Without this, express-rate-limit
// sees the proxy IP for every request and its X-Forwarded-For check throws.
app.set('trust proxy', 1);

// FRONTEND_URL is the canonical app URL — password-reset links and email
// templates build on it, so it must stay a single value. Additional allowed
// origins go in CORS_EXTRA_ORIGINS, comma-separated.
const trimSlash = u => u.trim().replace(/\/$/, '');
const allowedOrigins = [
  trimSlash(process.env.FRONTEND_URL || 'http://localhost:3000'),
  ...(process.env.CORS_EXTRA_ORIGINS || '').split(',').map(trimSlash).filter(Boolean),
  'http://localhost:3000',
  'http://localhost:5173',
  // The Android app is the same web build inside a WebView; Capacitor serves it
  // from these fixed origins (androidScheme: https), so they are not the
  // developer's machine and stay allowed in production.
  'https://localhost',
  'capacitor://localhost',
];

// Private-network origins, for running the mobile app against a dev machine.
// Off in production — only meaningful while developing.
const LAN_ORIGIN = /^http:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;

// Vercel gives every deployment its own hostname (project-hash-org.vercel.app)
// and the dashboard links to that, not the stable domain. Allow the ones that
// belong to THIS project, derived from FRONTEND_URL — not every *.vercel.app.
const vercelProject = (trimSlash(process.env.FRONTEND_URL || '').match(/^https:\/\/([a-z0-9-]+)\.vercel\.app$/) || [])[1];
const PROJECT_DEPLOYMENT = vercelProject
  ? new RegExp(`^https://${vercelProject}-[a-z0-9-]+\\.vercel\\.app$`)
  : null;

// ── MIDDLEWARE ────────────────────────────────────────────────────────────────
// A JSON API never loads a script, a style or an image of its own, so the
// tightest possible policy costs nothing here. Defence in depth, not a fix for
// a live hole: a CSP only constrains a browser rendering the response as a
// document, and these responses are read by axios, the Android WebView and
// Razorpay's servers, where it is inert. It matters only if someone points a
// browser straight at an API URL. (The 404 page was never uncovered — Express's
// finalhandler sets its own default-src 'none' and escapes the path.)
//
// SERVE_FRONTEND mode is the exception: there the same process serves the SPA,
// and that page does need scripts, styles and fonts. This tracks
// frontend/vercel.json — keep the two in step. Note it allows the hosted API
// origins as well as 'self', so a build whose VITE_API_URL points at a
// different host still works.
app.use(helmet({
  contentSecurityPolicy: process.env.SERVE_FRONTEND === 'true'
    ? {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          scriptSrc: ["'self'", 'https://*.razorpay.com', 'https://accounts.google.com/gsi/client'], // + Google Identity Services (Continue with Google)
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com/gsi/style'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'https://*.razorpay.com', 'https://*.code.run', 'https://api.parikshapro.in', 'https://api-test.parikshapro.in', 'https://api.rankdeskai.in', 'https://api-test.rankdeskai.in', 'https://accounts.google.com/gsi/'],
          frameSrc: ['https://*.razorpay.com', 'https://accounts.google.com/gsi/'],
          workerSrc: ["'self'", 'blob:'],
        },
      }
    : {
        // useDefaults would merge helmet's script-src/style-src/img-src in. A
        // JSON API loads nothing, so the shortest policy is also the strictest.
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
      },
}));
app.use(compression());
app.use(require('./middleware/apiMetrics').middleware);   // per-route hit/latency counters, in memory; never throws (docs/admin-portal.md 4.5)
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(cors({
  origin: (origin, cb) => {
    // No origin = server-to-server, curl or the Razorpay webhook
    if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) return cb(null, true);
    // This project's own Vercel deployment URLs (per-deploy and per-branch)
    if (PROJECT_DEPLOYMENT && PROJECT_DEPLOYMENT.test(origin)) return cb(null, true);
    // Any Vercel app — test environment only, never production
    if (process.env.ALLOW_VERCEL_PREVIEWS === 'true' && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) return cb(null, true);
    // Mobile app talking to a dev machine on the local network
    if (process.env.ALLOW_LAN_ORIGINS === 'true' && LAN_ORIGIN.test(origin)) return cb(null, true);
    // Refuse by omitting the CORS headers — throwing here would turn every
    // stray origin into a 500 with a stack trace in the logs.
    console.warn(`CORS blocked: ${origin}`);
    return cb(null, false);
  },
  credentials: true,
}));

// Raw body for Razorpay webhook
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ── RATE LIMITING ─────────────────────────────────────────────────────────────
const { limiter, authLimiter, aiLimiter } = require('./middleware/limiters');

app.use('/api/', limiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/auth/verify-email', authLimiter);
app.use('/api/auth/resend-otp', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/study/ai-note', aiLimiter);
app.use('/api/tutor/chat', aiLimiter);
// POST /api/exams/:id/start is rate limited inside the route (routes/exams.js startLimiter), so no path variant can skip it.
// /exams/attempts/:id/analyze and /translate both call an LLM and were covered
// only by the general 1000-per-15-minutes limit — one account could spend the
// whole day's provider quota from a loop. Matched by regex because the routes
// that sit beside them (submit, results, progress) are cheap and must not be
// throttled to five a minute.
app.use(/^\/api\/exams\/attempts\/[^/]+\/(analyze|translate)$/, aiLimiter);

// ── ROUTES ────────────────────────────────────────────────────────────────────
const authRoutes = require('./routes/auth');
const examRoutes = require('./routes/exams');
const paymentRoutes = require('./routes/payments');
const { userRouter, contestRouter, forumRouter, studyRouter, tutorRouter, adminRouter } = require('./routes/misc');
const { mentorRouter, mentorAdminRouter } = require('./routes/mentors');

const { adminRouter: olympiadAdmin, studentRouter: olympiadStudent } = require('./routes/olympiad');

app.use('/api/auth', authRoutes);
app.use('/api/exams', olympiadStudent); // /olympiad/spec and /attempts/:id/flag; mounted first, shares no path with examRoutes
app.use('/api/exams', examRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/user', userRouter);
app.use('/api/user', require('./routes/account')); // DELETE /account only; its own file so misc.js stays untouched
app.use('/api/contests', contestRouter);
app.use('/api/forum', forumRouter);
app.use('/api/study', studyRouter);
app.use('/api/tutor', tutorRouter);
app.use('/api/admin', adminRouter);
app.use('/api/rankings', require('./routes/rankings').router);
app.use('/api/mentors', mentorRouter);
app.use('/api/admin', mentorAdminRouter);
app.use('/api/admin', olympiadAdmin); // question bank: build, review, flags

// ── HEALTH CHECK ──────────────────────────────────────────────────────────────
// Also the keep-alive target for the uptime pinger, so keep it cheap (no DB hit).
app.get('/api/health', (req, res) => res.json({
  status: 'ok',
  timestamp: new Date(),
  env: process.env.NODE_ENV,
  app_env: process.env.APP_ENV || 'local',
  uptime_s: Math.round(process.uptime()),
}));

// Liveness above is deliberately DB-free. This one is the DB check: UptimeRobot
// should hit this too, or a dead database only surfaces when a student complains.
app.get('/api/health/deep', async (req, res) => {
  try {
    const { sequelize } = require('./models');
    await Promise.race([
      sequelize.query('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DB timeout')), 3000)),
    ]);
    res.json({
      status: 'ok', db: 'up', timestamp: new Date(),
      env: process.env.NODE_ENV || 'development',
      app_env: process.env.APP_ENV || 'local',
      uptime_s: Math.round(process.uptime()),
    });
  } catch (err) {
    // No err.message here — this route is public and a Sequelize connection
    // error names the host, the user and the driver.
    console.error('[health/deep]', err.message);
    res.status(503).json({
      status: 'error', db: 'down',
      env: process.env.NODE_ENV || 'development',
      app_env: process.env.APP_ENV || 'local',
      uptime_s: Math.round(process.uptime()),
    });
  }
});

// ── SERVE FRONTEND (only when the backend also hosts the SPA) ─────────────────
// On Vercel the frontend is separate, so this stays off — otherwise unknown
// routes 500 trying to read a frontend/dist that was never built here.
if (process.env.SERVE_FRONTEND === 'true') {
  app.use(express.static(path.join(__dirname, '../frontend/dist')));
  app.use((req, res) => res.sendFile(path.join(__dirname, '../frontend/dist/index.html')));
}

// ── ERROR HANDLER ─────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  // Anything that reaches here is unhandled, so err.message is whatever the
  // driver or a library produced — a Sequelize failure names the host, the
  // table or the column. The route handlers were cleaned up for this; the
  // handler underneath them was not. A deliberate err.status (a 4xx thrown on
  // purpose) still carries its own message, since that one was written for a
  // user to read.
  const deliberate = err.status && err.status < 500;
  res.status(err.status || 500).json({ error: deliberate ? err.message : 'Something went wrong' });
});

// ── DATABASE CONNECT & START ──────────────────────────────────────────────────
const { sequelize } = require('./models');

const startServer = async () => {
  try {
    await sequelize.authenticate();
    console.log('✅ MySQL connected');

    // DB_SYNC: alter (dev/test default) | sync | none (production default).
    // alter rewrites live tables, so production runs it deliberately, not on
    // every boot.
    const syncMode = process.env.DB_SYNC || (process.env.NODE_ENV === 'production' ? 'none' : 'alter');
    if (syncMode === 'alter') {
      await sequelize.sync({ alter: true });
      console.log('✅ Tables synced (alter)');
    } else if (syncMode === 'sync') {
      await sequelize.sync();
      console.log('✅ Tables synced');
    } else {
      console.log('ℹ️  DB_SYNC=none — schema left untouched');
    }

    // With DB_SYNC=none a model added since the last deliberate sync has no
    // table, and the first request that touches it 500s — forever, with an error
    // that names a table rather than the release that forgot to migrate it.
    // Checking here turns that into one obvious line at boot.
    //
    // This is a diagnostic, so it is written to be incapable of affecting boot:
    // it never throws, and it gives up after 5s rather than letting a wedged
    // driver hold the process before app.listen. A backend that will not start
    // is a worse outage than the one missing feature it would have warned about.
    const checkTable = async (name, attributes = ['id'], hint) => {
      try {
        const model = require('./models')[name];
        if (!model || typeof model.findOne !== 'function') return;
        await Promise.race([
          model.findOne({ attributes, limit: 1 }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 5s')), 5000)),
        ]);
      } catch (err) {
        console.error(
          `[schema] Table for ${name} is missing or unreadable (${err.message}).\n` +
          (hint || '         Run one deploy with DB_SYNC=alter to create it, then set DB_SYNC=none again.\n' +
          '         Until then exam generation will fail. See DEPLOYMENT.md, "Schema changes".')
        );
      }
    };
    await checkTable('UsageCounter');
    // Olympiad: two new tables, plus columns added to tables that every exam route reads
    // (docs/migrations/2026-10-olympiad.sql — apply BEFORE deploying this code).
    await checkTable('QuestionBank');
    await checkTable('QuestionFlag');
    await checkTable('ScheduledExam', ['class_level', 'paper_variant']);
    await checkTable('ExamAttempt', ['class_level', 'paper_variant']);
    await checkTable('ExamAttempt', ['opened_at'], '         Apply docs/migrations/2026-11-exam-opened-at.sql (not DB_SYNC=alter) BEFORE this code runs. Until then every exam route (start, progress, submit, results) returns 500.');
    await checkTable('GeneratedExam', ['source']);
    await checkTable('User', ['google_sub'], '         Apply docs/migrations/2026-10-google-login.sql (not DB_SYNC=alter) BEFORE this code runs. Until then EVERY authenticated route and login return 500.');
    // Admin audit log: user PATCH (role / plan / credits / verified) FAILS CLOSED without it, so those admin actions return 500.
    await checkTable('ApiMetricHourly', ['hour_start', 'route', 'status', 'count', 'total_ms', 'max_ms', 'b_lt100', 'b_ge10000'], '         Apply docs/migrations/2026-10-api-metrics.sql (not DB_SYNC=alter). Until then API metrics flushes are dropped and Admin > API Logs shows an error; nothing else is affected.');
    await checkTable('AdminAuditLog', ['id', 'actor_id', 'actor_role', 'action', 'target_type', 'target_id', 'changes', 'reason', 'created_at'], '         Apply docs/migrations/2026-10-admin-audit.sql (not DB_SYNC=alter). Until then admin role / plan / credit changes return 500.');

    // ── CRON JOBS ─────────────────────────────────────────────────────────────
    // Off by default on a sleeping test instance (ENABLE_CRON=false) so it
    // never fires reminder pushes at real users.
    const cronEnabled = process.env.ENABLE_CRON !== 'false';
    const schedule = (expr, fn, opts) => { if (cronEnabled) cron.schedule(expr, fn, opts); };
    console.log(cronEnabled ? '⏱️  Cron jobs enabled' : '⏸️  Cron jobs disabled (ENABLE_CRON=false)');

    // Exam reminders (T-24h, 1h, 30m, 15m, 1m) and the status sweeps, every 5
    // minutes. The reminder logic and its once-per-tier guard live in
    // utils/notifyJobs.js; it runs first so it still sees 'pending' exams.
    schedule('*/5 * * * *', async () => {
      try {
        const { ScheduledExam } = require('./models');
        const { Op } = require('sequelize');
        const now = new Date();
        await require('./utils/notifyJobs').runReminders().catch(e => console.error('[cron] reminders:', e.message)); // a reminder failure must not skip the sweeps below

        // Mark overdue pending exams as active (past scheduled time)
        await ScheduledExam.update({ status: 'active' }, { where: { status: 'pending', scheduled_at: { [Op.lte]: now } } });

        // A start that died mid-generation leaves its row 'generating' and invisible: hand it back (utils/sweeps.js).
        // Before the expiry sweep, so a row whose window has also passed is expired in the same tick.
        await require('./utils/sweeps').releaseStuckGenerating(now).catch(e => console.error('[cron] stuck generating:', e.message));

        // Expire exams past grace window
        await ScheduledExam.update({ status: 'expired' }, { where: { status: 'active', expires_at: { [Op.lt]: now } } });
      } catch (e) { console.error('Cron error:', e.message); }
    });

    // (No "unfinished test" nudge any more: a test that is left is finished, not resumable - see POST /api/exams/active/abandon.)

    // Plan ending within 3 days, once per expiry date. Daily at 10:00 IST, not
    // hourly - nobody wants this at 3am.
    schedule('0 10 * * *', async () => {
      try { await require('./utils/notifyJobs').runPlanExpiry(); } catch (e) { console.error('[cron] plan expiry:', e.message); }
    }, { timezone: 'Asia/Kolkata' });

    // API metrics: flush timer + daily retention on the same timer, independent of ENABLE_CRON (rows older than API_METRICS_RETENTION_DAYS, default 40, in small batches). Drops on error; table: 2026-10-api-metrics.sql.
    require('./middleware/apiMetrics').start();

    // Purge expired question cache rows every hour
    schedule('0 * * * *', async () => {
      try {
        const { QuestionCache } = require('./models');
        const deleted = await QuestionCache.destroy({ where: { expires_at: { [require('sequelize').Op.lt]: new Date() } } });
        if (deleted) console.log(`[Cache] Purged ${deleted} expired question cache rows`);
      } catch (e) {}
    });

    // Contest status updates every 5 minutes — nobody can enroll in a contest
    // between minute 1 and minute 5 differently than at minute 5, and this was
    // burning ~43,200 runs/month against the free TiDB request-unit quota.
    schedule('*/5 * * * *', async () => {
      try {
        const { Contest } = require('./models');
        const now = new Date();
        // Open registration 3 days before
        const threeDays = new Date(now.getTime() + 3 * 24 * 3600000);
        await Contest.update({ status: 'registration_open' }, { where: { status: 'upcoming', scheduled_at: { [require('sequelize').Op.lte]: threeDays } } });
        // Go live
        await Contest.update({ status: 'live' }, { where: { status: 'registration_open', scheduled_at: { [require('sequelize').Op.lte]: now } } });
        // Complete
        const completedCandidates = await Contest.findAll({ where: { status: 'live' } });
        for (const c of completedCandidates) {
          const endTime = new Date(c.scheduled_at.getTime() + c.duration_minutes * 60000);
          if (now > endTime) await c.update({ status: 'completed' });
        }
      } catch (e) {}
    });

    // 0.0.0.0 — container platforms route to the published port, not localhost
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`\n🚀 RankDesk backend running on port ${PORT}`);
      console.log(`📡 Health: http://localhost:${PORT}/api/health`);
      console.log(`🌍 Mode: ${process.env.NODE_ENV} / ${process.env.APP_ENV || 'local'}`);
    });

    // Platforms send SIGTERM on redeploy — finish in-flight requests first
    const shutdown = (signal) => {
      console.log(`\n${signal} received — shutting down`);
      // best effort: write the last <60 s of metrics before the pool closes (capped at 3 s; the 10 s kill timer below still fires)
      const flushed = Promise.race([require('./middleware/apiMetrics').flush(), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
      server.close(() => flushed.finally(() => sequelize.close()).finally(() => process.exit(0)));
      setTimeout(() => process.exit(1), 10000).unref();
    };
    ['SIGTERM', 'SIGINT'].forEach(sig => process.on(sig, () => shutdown(sig)));
  } catch (err) {
    console.error('❌ Failed to start:', err.message);
    process.exit(1);
  }
};

startServer();
