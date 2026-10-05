# Admin Portal — spec

Status: draft for founder review · Owner: pm-product · Date: 2026-10-05
Scope chosen by founder: "full, all of it". This doc says what that means in the smallest PRs.

## 0. Problem, in one line

Admin abhi student app ke andar baitha hai: `/admin/*` renders `pages/admin/index.jsx` inside the
student `Shell` (`frontend/src/routes.jsx:189-193`), so the admin sees student nav, and money/support
jobs (refunds, "I paid but no plan") are done with raw SQL. That is slow and leaves no record.

**Who it is for:** the founder today; one more person (content reviewer for the olympiad bank) is a guess, see Q1.
**Success (numbers):** (a) every refund close-out after PR7 goes through the UI with an audit row, zero
hand-run `UPDATE transactions`; (b) "user paid, no plan" support answered from one screen in under
2 minutes (founder self-timed, a guess to be checked); (c) the route authz test passes for 100% of `/api/admin/*` routes.
**Cost:** ~12 dev days total (rough, §7). **AI cost: ₹0** — no admin screen calls an LLM. Infra: a few indexed queries per page.

## 1. Goals and non-goals

| Goals (v1) | Non-goals (explicitly out) |
|---|---|
| Own layout at `/admin`: sidebar + topbar, "Admin panel", zero student nav | A separate app, subdomain or Vercel project |
| Existing 7 tabs + Question bank moved in, behaviour unchanged | Redesigning the existing screens (move first, polish later) |
| Dashboard home with only numbers the backend can produce | DAU, retention, conversion, MRR charts (backend cannot produce them; ask analyst-data) |
| Payments: order lookup, read-only refund-due list (close-out dropped, §10 #3) | Calling Razorpay's Refund API from our backend (refund stays manual in the Razorpay dashboard) |
| Olympiad bank: coverage, flags, review, admin series list | Bulk approve; any LLM call outside the existing `POST /admin/bank/build` |
| User detail + support, deleted accounts listed separately | Searching deleted accounts by email (email is gone by design), CSV export, impersonation / "login as user" |
| System: health, mail, push, AI quota and spend, flags (read-only) | Toggling `app_settings` flags from the UI (stays SQL in v1, see Q4) |
| Audit log for every admin write on money / user data | Editing or deleting audit rows from any API |
| Admin vs superadmin enforced server-side | Mentors admin UI (backend exists in `routes/mentors.js`; feature is flag-off; later PR) |
| Web only | Admin in the Android app (already excluded by `!IS_NATIVE`; keep it so) |

## 2. Ground truth (read 2026-10-05 in this worktree; not re-checked against latest origin/master)

| What | Where | Note |
|---|---|---|
| `adminAuth` | `backend/middleware/auth.js:49` | role `admin` OR `superadmin`. **No route anywhere distinguishes superadmin today.** Only `config/seed.js` creates one |
| Admin routes | `routes/misc.js:491-691`, `routes/olympiad.js:43-315`, `routes/mentors.js:119-165` | all mounted at `/api/admin` (`server.js:149-153`) |
| Refund marker | `routes/payments.js:87` `markRefundDue` | writes `metadata.refund_due`, `refund_due_at`. Close-out today = hand SQL `UPDATE transactions SET status='refunded'` (comment at `payments.js:59-62`) |
| Deleted accounts | `routes/account.js:1-30` | row kept, `name='Deleted user'`, email `deleted-<tag>-<rand>@deleted.invalid`; attempts, schedules, flags, forum etc. **deleted**; only `transactions` + `subscriptions` remain |
| Quota | `usage_counters` (scope, metric, day) | metrics seen: global `ai_requests` (cap `GLOBAL_DAILY_AI`, default 400), global `fallback_paise` (cap `FALLBACK_DAILY_PAISE`, default 5000), global `bank_builds` (cap `OLYMPIAD_BUILD_DAILY_CAP`, 10), per-user `papers` |
| Series list gap | `frontend/src/pages/admin/bankUtil.js:3-7` | admin has no "list series" call; UI falls back to a hard-coded `FALLBACK_SERIES` |

**Problems found while reading (fix in PR2/PR3; PR2 needs reviewer-security):**

| # | Where | Problem |
|---|---|---|
| P1 | `PUT /admin/users/:id` (`misc.js:527`) | Any admin can set `role` to `superadmin`, including on their own row. No validation, no audit, works on deleted rows |
| P2 | `PUT /admin/contests/:id`, `PUT /admin/forum/posts/:id` | `update(req.body)` mass assignment: fee, `generated_exam_id`, `user_id`, vote counts all writable |
| P3 | `GET /admin/users`, `GET /admin/transactions` | `limit` uncapped (`?limit=100000`), `status` not validated, `search` LIKE wildcards not escaped |
| P4 | Forum moderation UI (`pages/admin/index.jsx:433`) | sends `status: 'pin' / 'unpin' / 'remove'`; enum is `active / removed / flagged`. **Likely broken; unverified** — qa-functional to confirm on local stack |
| P5 | `POST /admin/notifications/broadcast` | no length/type validation, pushes to every device, no audit |
| P6 | `ProtectedRoute` (`routes.jsx:98`) | a fresh admin account with `total_tests = 0` is redirected to `/welcome` before reaching `/admin` |

## 3. Information architecture

Layout: `AdminLayout` (new, lazy chunk) = left sidebar + topbar. Mounted at `/admin/*` **without** the student `Shell`.
Topbar: "Admin panel" · env badge from `/api/health/deep` `app_env` (red for production — mistakes there cost money) ·
admin name + role badge · "Open student app" (`/dashboard`) · Logout. Desktop-first (≥1024px); below 900px the sidebar collapses to a menu button. English only.

| Sidebar section | Route | Screen | Source |
|---|---|---|---|
| Home | `/admin` | Dashboard | new (§4.0) |
| People | `/admin/users` | User list | moved (Users tab) |
| | `/admin/users/:id` | User detail + support | new (§4.3) |
| | `/admin/users/deleted` | Deleted accounts | new (§4.3) |
| Money | `/admin/payments` | Transactions + order lookup | moved + new (§4.1) |
| | `/admin/payments/refunds` | Refund-due queue | new (§4.1) |
| Content | `/admin/bank` | Question bank (build / review / flags tabs as today) | moved (`QuestionBank.jsx`) |
| | `/admin/contests` | Contests | moved |
| | `/admin/forum` | Forum moderation | moved (+ P4 fix) |
| | `/admin/broadcast` | Broadcast | moved |
| Insights | `/admin/analytics` | Signups / plans / exam popularity charts | moved (recharts stays in admin chunk) |
| System | `/admin/system` | Health, mail, push, AI quota, flags | new (§4.4) |
| | `/admin/audit` | Audit log | new (§5) |

`/admin/question-bank` → redirect to `/admin/bank` (old bookmarks). Unknown `/admin/x` → `/admin`.
Login: on web, a user with role admin/superadmin lands on `/admin`; native never does. Admin routes skip the `/welcome` redirect (P6).

### 4.0 Dashboard home — every number and where it comes from

| Card | Endpoint | Exists? |
|---|---|---|
| Users (live) / new today | `GET /admin/stats` | yes |
| Tests submitted total / today | `GET /admin/stats` | yes |
| Revenue, all time, incl. GST, excl. refund-due | `GET /admin/stats` `total_revenue` | yes — label it exactly that |
| Refunds owed (count) | `GET /admin/transactions?refund_due=true&status=success&limit=1` → `total` | yes |
| Open question flags | `GET /admin/flags?status=open&limit=1` → `total` | yes |
| Drafts awaiting review | `GET /admin/bank?review_status=draft&limit=1` → `total` | yes |
| AI calls today / cap; Claude fallback ₹ today / cap | `GET /admin/system/usage` | **new** (PR10) |
| API + DB status, env, uptime | `GET /api/health/deep` | yes |
| Pending mentor requests | `GET /admin/mentor-requests` | exists; whether it returns a total is **unverified** — hide card until checked |

Dashboard makes ≤ 7 requests and **never** auto-calls `/mail/status` or `/push/status` (each opens an outbound connection; `diagnosticLimiter` 10/min). Active contests card only while `contests_enabled` is on. Any card whose request fails shows "—" + the error, never 0.

## 4. Modules

Conventions for every new endpoint: `adminAuth` (or `superadminAuth`, §5) on the route itself; express-validator with
`.isString()` / `.not().isArray()` **before** `isUUID/isIn/isEmail`; `page` 1-10000, `limit` 1-50 (default 20);
responses use an **allow-list** of user columns (`SAFE_USER`), not the current exclude-list; errors `{ error, reason? }`.

### 4.1 Payments and refunds

Stories: *As superadmin, I see every payment we owe back, refund it in Razorpay, and record that here in one step.*
*As admin, I paste a Razorpay order/payment id from a support mail and see that order and its user.*

| Method | Path | Authz | Validation | Status |
|---|---|---|---|---|
| GET | `/admin/transactions` | admin | `status` isString+isIn(4 values), `refund_due` isIn('true'), `user_id` isUUID, page/limit caps | exists; **harden** (P3) + add `user_id` filter |
| GET | `/admin/transactions/lookup?q=` | admin | `q` isString, trim, 6-64 chars, `^[A-Za-z0-9_-]+$` | **new**. Exact match on `razorpay_order_id`, `razorpay_payment_id`, `invoice_number` or `id`. No LIKE. Max 5 rows |
| ~~POST~~ | ~~`/admin/transactions/:id/refund-close`~~ **DROPPED, see §10 #3 (no refund system in the app)** | ~~superadmin~~ | `id` isUUID; `refund_ref` isString, `^rfnd_[A-Za-z0-9]{8,30}$`; `note` optional isString ≤255 | **new**. Conditional UPDATE `WHERE id=? AND status='success'` and refund_due set; sets `status='refunded'`, adds `metadata.refunded_at / refunded_by / refund_ref`. Audit row in the **same DB transaction**. 409 `not_refundable` otherwise |

Screens: Payments list (filters: status, refund-due, user) + lookup box on top. Refunds queue = refund-due & status success, oldest first, showing date, amount incl. GST, Razorpay payment id (copy button), "Deleted user" or name, age in days.
Close-out = modal: paste `rfnd_…` id, optional note, confirm. Empty: "No refunds owed." Error: show server `error`; 409 → "Already closed or not refund-due, reload."
Rule: we do not refund for the user; the button records a refund the founder already made in Razorpay. Copy says so.
Unverified: the exact Razorpay refund-id format; dev-backend to confirm the regex against Razorpay docs.

### 4.2 Olympiad bank and flags

Stories: *As reviewer, I see per class how far each section is from a full paper, clear drafts, and resolve flags.*

| Method | Path | Authz | Status |
|---|---|---|---|
| GET | `/admin/bank/coverage` | admin, `bankAdminLimiter` | exists |
| GET / PATCH | `/admin/bank`, `/admin/bank/:id` | admin | exists (validated, AI never approves) |
| GET / PATCH | `/admin/flags`, `/admin/flags/:id` | admin | exists; flags carry `user_id` only, keep it so |
| POST / GET | `/admin/bank/build`, `/admin/bank/jobs/:id` | admin | exists; the only LLM spend in admin, capped by `bank_builds` + `ai_requests` |
| GET | `/admin/bank/series` | admin, `bankAdminLimiter` | **new**. Returns `SERIES` from `utils/olympiad.js` (id, name, classes, variants). No DB. Lets the UI drop `FALLBACK_SERIES` |

Change: PATCH bank and PATCH flags also write an audit row (approve/reject/suspend/uphold/dismiss). Screens unchanged apart from moving under `/admin/bank` and using the series endpoint. Launch-gate check stays per `docs/olympiad-launch-gate.md`.

### 4.3 User detail and support

Stories: *As admin, from a support mail I find the user, see plan, credits, payments and recent tests, and fix credits with a reason.*
*As superadmin, I can see that a deleted account had a payment, without learning who it was.*

| Method | Path | Authz | Validation / limits | Status |
|---|---|---|---|---|
| GET | `/admin/users` | admin | `search` isString, 3-100 chars, `%`/`_` escaped; `deleted` isIn('true') | exists; harden; `deleted=true` returns **only** anonymised rows: id, created_at, updated_at, plan, txn count |
| GET | `/admin/users/:id` | admin | isUUID | **new**. SAFE_USER fields + counts (attempts, transactions, open subscription). Deleted row → `{ deleted: true }` + retained fields only |
| GET | `/admin/users/:id/transactions` | admin | page/limit ≤50 | **new** (or `/admin/transactions?user_id=`; pick one in PR8) |
| GET | `/admin/users/:id/attempts` | admin | page/limit ≤50 | **new**. Summary columns only (exam, score, status, dates). **Never `answers` or `ai_analysis`** |
| PATCH | `/admin/users/:id` | admin: `tests_remaining` (0-500), `is_verified`; superadmin: `plan_type`, `plan_expiry`, `role` | `reason` required isString 3-255; each field typed; 409 `account_deleted` on deleted rows; 403 on own role change; 409 `last_superadmin` | **replaces** `PUT /admin/users/:id` (P1). Audit row per call with before/after of changed fields |

Screens: list (search, plan badge, joined) → detail page: profile card, plan + credits, transactions table, last 20 attempts, "Adjust" form with mandatory reason, recent audit entries for this user.
Deleted accounts: separate list with a banner "Anonymised. No name, email or test history exists." Shows id, "last changed" date, transactions. There is no `deleted_at` column; `updated_at` is shown as "last changed", **not** as deletion time.
Empty: "No user matches." Error: server text.

### 4.4 System, health and AI spend

| Method | Path | Authz | Status |
|---|---|---|---|
| GET | `/api/health/deep` | public | exists |
| GET | `/admin/mail/status`, `/admin/push/status`; POST `/admin/push/test` | admin, `diagnosticLimiter` | exist; behind a "Check" button, never on load |
| GET | `/admin/system/usage?days=7` | admin | **new**. `days` 1-30. Reads `usage_counters` scope `global` for `ai_requests`, `fallback_paise`, `bank_builds` + SUM of per-user `papers` per day; returns caps from env as numbers. ≤ 4×30 rows |
| GET | `/admin/settings` | admin | **new**, read-only: `contests_enabled`, `mentorship_enabled`, `olympiad_enabled` (missing row = off) |

Screen: health strip, "Check mail" / "Check push" buttons, AI table (day, calls/cap, fallback ₹/cap, builds/cap), flags as on/off pills with the SQL to change them shown as text.
Honesty: `fallback_paise` is our **estimate** reserved before the call (`utils/ai.js`), not a provider bill — label it "estimated". The quota "day" boundary is whatever `utils/quota.js` uses (unverified whether IST or UTC; dev-backend to state it in the response).

### 4.5 API monitoring (new, founder request)

**What the founder wants to see:** which API is slow, which fails, how many hits each gets.

**Data source:** none exists today (only `morgan` text logs on Northflank, not queryable). Needs a request-metrics collector.

**Design (cheap on free-tier TiDB, no PII):**
- Express middleware mounted before the routers: on `res.on('finish')` record `method`, **route pattern** (`req.baseUrl + req.route.path`, e.g. `/api/exams/:id/start`, never the real URL, never query string, never user id, IP, body or headers), status code, duration ms. Unmatched requests (scanners, 404s) go into one bucket `unmatched`, so route cardinality stays bounded; cap the in-memory map at ~500 keys.
- Aggregate **in memory** per hour bucket: `count`, `total_ms`, `max_ms`, and 6 latency buckets (<100, <300, <1000, <3000, <10000, ≥10000 ms). p50/p95 are **estimates from these buckets**, labelled as such.
- Flush every 60 s (and on SIGTERM) with an upsert that **adds** to the row, so multiple instances and restarts do not double count. Lose at most ~60 s on a crash; say so in the UI.
- Table `api_metrics_hourly`: unique `(hour_start, method, route, status)`; a daily cron deletes rows older than 30 days (`API_METRICS_RETENTION_DAYS`, new env var, add to `.env.example` and DEPLOYMENT.md). Expected size: routes (~150) × statuses (~4) × 24 h × 30 d is the ceiling, in practice far less.
- Exclude `/api/health*` and the metrics endpoints themselves from recording.

| Method | Path | Authz | Notes |
|---|---|---|---|
| GET | `/admin/system/api-metrics?hours=24&sort=hits\|slow\|errors&route=` | admin | `hours` 1-168 (clamped), `sort` allow-list, `route` substring escaped for LIKE, ≤ 200 rows. Returns per route: hits, error count (5xx), client-error count (4xx), error rate, avg ms, estimated p95, max ms. |
| GET | `/admin/system/api-metrics/series?route=&hours=24` | admin | hourly points for one route: hits, 5xx, avg ms (≤ 168 points). |

Screen: tabs **Busiest / Slowest / Failing**, time range 1h/24h/7d, route search, a sparkline per route, row click opens the hourly chart. Honesty: "Counts from the moment collection was deployed; the last minute may be missing; p95 is estimated." No individual requests, no error messages, no user data are shown or stored.
Security: admin-only, read-only, no new write path from the client; the collector must never throw into the request path (try/catch, drop on error) and must not add more than a few µs per request.

## 5. Roles and audit log

**Role model.** Today `admin` = `superadmin` everywhere. Proposed: add `superadminAuth` next to `adminAuth` in `middleware/auth.js`.

| Action | admin | superadmin |
|---|---|---|
| Read everything in the portal | yes | yes |
| Bank build / review, flags, forum moderation, contests | yes | yes |
| Grant test credits, mark verified | yes (audited, reason) | yes |
| Change plan / plan_expiry | no | yes |
| Change any `role` | no | yes (never own row, never the last superadmin) |
| Refund close-out | dropped (no refund system in the app, §10 #3) | dropped |
| Broadcast | no (see Q1) | yes |
| Read audit log | own entries | all |

Frontend hides superadmin buttons for admins; the server is what refuses (403 `superadmin_required`).

**Audit log.** Append-only table; written by a helper `audit(req, { action, target_type, target_id, changes, reason }, t)`.
Role / plan / credit / verified changes on a user write it **inside the same transaction** as the change (fail closed: no audit row, no change).
Bank/forum/contest actions write it after the change (fail open, log the error) — they are not money.
`changes` holds `{ field: [before, after] }` for changed fields only and **never** names, emails, message bodies or tokens; ids are enough.
No IP or user agent stored (PII minimisation; reconsider if more admins join).

Action names (v1): `user.update`, `user.role`, `user.plan`, `broadcast.send`, `contest.create`, `contest.update`, `forum.moderate`, `bank.review`, `bank.edit`, `bank.build`, `flag.resolve`, `mentor.create`, `mentor.update`, `mentor_request.update` (later: `setting.update` with the flag toggle). `txn.refund_close` was dropped with the refund close-out. Only user PATCH (role / plan / credits / verified) fails closed; everything else is best-effort.

`GET /admin/audit?actor_id&target_type&target_id&action&page&limit` (as built in PR #47: `page` 1..10000, `limit` 1..100, newest first, response `{entries,total,page,limit}`; offset paging, so a row written between two page loads can shift a page by one. A `before=<created_at>` cursor is a later option if the log gets large) — admin sees own rows, superadmin all. No PUT/DELETE route exists.
Account deletion (`routes/account.js`) must **not** touch audit rows (they hold ids, no PII).

Migration: the real file is `docs/migrations/2026-10-admin-audit.sql` (PR #44). It is the source of truth; the earlier DDL sketch in this spec was dropped because it differed (no `updated_at`, `DATETIME(3)`, `CHAR(36) BINARY` ids).sql
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id CHAR(36) NOT NULL PRIMARY KEY,
  actor_id CHAR(36) NOT NULL,
  actor_role VARCHAR(20) NOT NULL,
  action VARCHAR(48) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(64) NULL,
  changes JSON NULL,
  reason VARCHAR(255) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
);
CREATE INDEX ix_audit_created ON admin_audit_log (created_at);
CREATE INDEX ix_audit_actor ON admin_audit_log (actor_id, created_at);
CREATE INDEX ix_audit_target ON admin_audit_log (target_type, target_id);
```

Verify: `SHOW TABLES LIKE 'admin_audit_log';` and `SHOW INDEX FROM admin_audit_log;`. Rollback: `DROP TABLE admin_audit_log;` (only before PR5 is deployed).
Add row 9 to `docs/migrations/README.md`: "needed by PR5 `feat/admin-audit`; if skipped, every audited money/role action returns 500 (fail closed)". Model `AdminAudit` in `models/index.js`, `underscored: true`. dev-backend to check the column types match how the other UUID tables were created in `docs/migrations/*.sql`.

## 6. Security checklist (reviewer-security uses this per PR)

- [ ] Every `/api/admin/*` route has `adminAuth`/`superadminAuth` **on the route**. Extend the smoke test (`backend/tests/smoke.test.js:124`) into a matrix: no token → 401, student → 403, admin on superadmin route → 403, for every route.
- [ ] IDOR: every `:id` is `isString().isUUID()`; admin may read any user by design, so the guard is role + allow-listed fields, not ownership.
- [ ] Mass assignment: no `update(req.body)` anywhere under admin (P2). Explicit field lists.
- [ ] Rate limits: new `adminLimiter` 120/min per user on admin reads; 10/min on money writes (plan/role); `diagnosticLimiter` unchanged.
- [ ] Validation order: `.isString()` / `.not().isArray()` before `isEmail`/`isIn`/`isUUID`; caps on `limit`, `page`, `search` length; LIKE wildcards escaped.
- [ ] PII: `SAFE_USER` allow-list (no `password_hash`, `otp`, `refresh_token`, `reset_token`, `google_id`); attempts without `answers`; flags without reporter identity; no CSV export.
- [ ] Nothing about a student leaves our server from the admin portal: no LLM, no analytics SDK, no third-party error tracker with user payloads. Logs carry ids, not names/emails.
- [ ] Deleted users: excluded from lists by `notDeleted`; their own list shows anonymised fields only; all writes refuse `account_deleted` except refund close-out on their transactions.
- [ ] Self-protection: no own-role change; last superadmin cannot be demoted.
- [ ] Frontend: no secrets, no `VITE_*` admin keys; forum/user text rendered as text, never as HTML (the admin token sits in the same storage as a student's, so XSS here is worse).
- [ ] Admin chunk stays lazy and `!IS_NATIVE`; check the APK bundle has no `AdminLayout`.
- [ ] Demoted mid-session: any 403 `Admin access required` in the portal sends the user to `/dashboard`.

## 7. Delivery — small PRs, in order

| PR | Branch | Concern | Layer | Migration before merge? | reviewer-security | Rough days | Depends on |
|---|---|---|---|---|---|---|---|
| 0 | `docs/admin-portal-spec` | this spec | docs | no | no | — | — |
| 1 | `feat/admin-shell` | `AdminLayout`, nested routes, sidebar, existing tabs split into route pages **unchanged**, `/admin/question-bank` redirect, admin skips `/welcome`, web login lands admin on `/admin` | FE | no | yes (route guard) | 1.5 | designer mock |
| 2 | `fix/admin-api-hardening` | P1-P3, P5 validation; `superadminAuth`; PATCH users replaces PUT; authz matrix test | BE | no | **yes** | 1.5 | — |
| 3 | `fix/admin-forum-moderation` | P4 (after qa confirms) | FE | no | no | 0.25 | 1 |
| 4 | `chore/migration-admin-audit` | SQL file + README row 9 | docs | — (founder runs it on test, then prod, **before PR5 deploys**) | no | 0.25 | — |
| 5 | `feat/admin-audit` | model, `audit()` helper, wired into existing writes, `GET /admin/audit` | BE | **yes, #4 applied** | **yes** | 1.5 | 2, 4 |
| 6 | `feat/admin-payments-api` | order lookup + read-only refund-due list. **No refund-close** (founder: no refund system in the app) | BE | yes (#4) | **yes** | 0.5 | 5 |
| 7 | `feat/admin-payments-ui` | payments page, lookup box, read-only refund-due list | FE | no | **yes** (money data) | 0.75 | 1, 6 |
| 8 | `feat/admin-user-detail-api` | user detail, user txns/attempts, deleted list | BE | no | **yes** | 1 | 5 |
| 9 | `feat/admin-user-detail-ui` | detail page, adjust form, deleted list | FE | no | **yes** (user data) | 1.5 | 1, 8 |
| 10 | `feat/admin-system` | `/admin/system/usage`, `/admin/settings`, `/admin/bank/series` + System page + bank uses series | BE+FE | no | **yes** (new endpoints) | 1 | 1 |
| 11 | `feat/admin-dashboard` | dashboard home leads with app analytics (signups, actives, attempts, revenue), then the cards in §4.0, plus the audit log page | FE | no | no (reads only) | 1 | 5, 10 |
| 12 | `chore/migration-api-metrics` | SQL for `api_metrics_hourly` + README row | docs | founder runs it **before PR13 deploys** | no | 0.25 | — |
| 13 | `feat/admin-api-metrics` | collector middleware + flush + retention cron + the two endpoints + API monitoring page | BE+FE | **yes, #12 applied** | **yes** (new middleware on every request, new endpoints) | 2 | 1, 12 |
| 14 | `feat/admin-flag-toggle` | `PUT /admin/settings/:key` (whitelist of 3 keys, audited) + toggle UI | BE+FE | no | **yes** | 0.75 | 5, 10 |

Total ≈ 14 dev days (guess). If time runs short, **stop after PR7**: shell + hardening + audit + payments view is the part with money risk. PR13 (API monitoring) is the founder's second priority after the shell. PRs 8-11 are convenience.
Every PR: branch from `master`, PR to `master`, CI green, reviewer-logic always.

## 8. Who does what (max 2 agents at a time)

| Step | Agents (concurrent) | Output |
|---|---|---|
| A | designer + dev-backend | designer: one-page shell/IA mock (sidebar, topbar, env badge, empty/error states). dev-backend: PR2 |
| B | dev-frontend + reviewer-security | PR1 from the mock; security reviews PR2 |
| C | dev-backend + reviewer-logic | PR5, PR6; logic reviews PR1 |
| D | dev-frontend + reviewer-security | PR7; security reviews PR5/PR6 |
| E | qa-automation + qa-functional | authz matrix + refund close-out tests; functional run on local stack (`npm run qa:server`), incl. P4 and a deleted-user payment |
| F | dev-backend + dev-frontend | PR8-PR11, reviewed pairwise as above |

devops-deploy: migration #4 on the TiDB test cluster, then prod, before PR5 reaches `staging`/`master`.

## 9. Risks

- Moving tabs into routes silently changes behaviour → PR1 is move-only, reviewer-logic diffs it.
- Fail-closed audit makes refunds 500 if migration #4 was skipped → README row + boot log check.
- `/admin/stats` loads every successful transaction into memory for revenue; fine now, slow at large volume (threshold unverified).
- Superadmin split adds friction if the founder is the only admin forever → see Q1.

## 10. Founder decisions (2026-10-05) — these override the defaults above

| # | Question | Decision | What it changes |
|---|---|---|---|
| 1 | Who else gets admin? | Not now, maybe later | Build the admin/superadmin split anyway (§5): it costs little and the P1 role-escalation hole needs it. Founder is superadmin. |
| 2 | Landing after login | **Admin lands on the admin dashboard, showing app analytics** | PR1 redirect to `/admin`; dashboard home (§4.0) leads with usage analytics (signups, active users, attempts, revenue from existing `/admin/stats` and `/admin/analytics`), not with a to-do list. |
| 3 | Refunds | **The app has no refund system** | Drop the refund close-out endpoint and modal (old PR6/PR7 close-out part). Keep only a **read-only** "Payment captured, account deleted" list and order lookup, because #35 already writes `refund_due` and someone must see it. Refunds themselves stay manual in the Razorpay dashboard. Open point: with no close-out, rows stay listed forever; add a note/clear action later only if the list is ever non-empty. |
| 4 | Feature flags | **Admin can toggle them from the UI** | New `PUT /admin/settings/:key`, admin-only, **whitelist of three keys** (`contests_enabled`, `mentorship_enabled`, `olympiad_enabled`), value `'true'|'false'` only, every change audited (who, key, old, new). Payment switches (`PAYMENTS_LIVE`, Razorpay keys) are env vars and are **never** toggleable here. |
| 5 | Audit retention | **Keep forever** | No cleanup job on `admin_audit_log`. Rows hold ids and field diffs only. |
| 6 | API logs | **Show per-API latency, failures and hit counts** | New module §4.5 and PRs 12-13. Retention for metrics is a separate, shorter decision (default 30 days). |
