# Weekly Contest System — Design

**Status:** design only, nothing implemented · **Author:** tech-lead · **Date:** 2026-09-30

---

## 0. The problem, restated

The founder wants weekly Sunday contests, off behind a DB flag until he flips it, with paper
generation and reminder delivery driven by cron and a reminder queue, notifying enrolled users
at T-24h / T-1h / T-15m / T-1m over push and email, plus a confirmation email at enrollment.

The reading I picked: **he described the notification system, not the contest.** The contest
itself does not exist yet. Today a `Contest` row can be created and enrolled into, and that is
all — `contests.generated_exam_id` and `contests.results_published` are declared in
`backend/models/index.js` and written by no code anywhere; `contest_enrollments.attempt_id`,
`.rank` and `.score` likewise. `backend/routes/misc.js` has four read-only contest endpoints
(`GET /`, `GET /:id`, `GET /:id/leaderboard`, `GET /my/history`) and **no endpoint that starts
or submits a contest paper**. The 5-minute cron in `backend/server.js` only shuffles
`contests.status` between enum values. The leaderboard sorts on a `score` column that nothing
writes, so it has always returned an empty array.

So the notification design below is built as asked, but it is sequenced **after** a playable
contest, because a perfectly-delivered "your contest starts in 1 minute" push that opens a
screen with no Start button is worse for trust than sending nothing.

One line of dissent, since it is his call and I am designing it anyway: **four reminders is
three too many at zero users.** The T-1m push in particular changes nobody's behaviour — if
they are not at the device at T-15m they will not be at T-1m. It is built, it is flag-gated
per-kind, and I would ship it with T-1m off.

---

## 1. The minimum playable contest

This is the smallest thing worth deploying. Nothing below it is a contest.

1. Founder flips `app_settings.contests_enabled` to `true`.
2. He creates one contest by hand via the existing `POST /api/admin/contests`.
3. A cron pre-generates **one** paper for it, hours before the start, and stores it.
4. A user enrolls (free) — `POST /api/contests/:id/enroll`.
5. At the start time the user calls `POST /api/contests/:id/start`, gets the paper with the
   answer key stripped by the existing `forCandidate()`, and a server-computed time budget.
6. Autosave and resume work through the **existing, unchanged**
   `PATCH /api/exams/attempts/:id/progress`.
7. Submit goes through the **existing** `POST /api/exams/attempts/:id/submit`, which also
   writes `contest_enrollments.score` and `.attempt_id`.
8. Anyone still `in_progress` at contest end is force-submitted by cron from their autosaved
   answers.
9. After the end, cron computes `rank`, sets `results_published = true`, and only then do the
   leaderboard and the per-attempt results (which contain the answer key) unlock.

No reminders. No push. No weekly automation. No payment. That is Phase 1, and it is one PR.

---

## 2. The flag

### Where it lives

A new one-row-per-key table. Rejected alternative: an env var — flipping it would need a
Northflank redeploy, and the founder asked for a DB flag he can toggle with one SQL statement.

```sql
CREATE TABLE app_settings (
  `key`        VARCHAR(64)  NOT NULL,
  `value`      VARCHAR(255) NOT NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`key`)
);

INSERT INTO app_settings (`key`, `value`) VALUES ('contests_enabled', 'false');
```

He turns contests on with:

```sql
UPDATE app_settings SET value = 'true' WHERE `key` = 'contests_enabled';
```

### How it is read

One helper, `backend/utils/settings.js`:

```
getSetting(key, fallback) -> string    // module-level cache, 60s TTL, one PK read on miss
contestsEnabled() -> boolean           // getSetting('contests_enabled','false') === 'true'
```

60-second cache. A flip takes effect within a minute, and the steady-state cost of the flag is
at most one tiny primary-key read per minute even under load. If the read throws (cold TiDB
cluster), it returns the last known value, and `false` if there is no last known value —
**fail closed**, because failing open means an unannounced contest goes live.

### What every path does when it is false

| Path | Behaviour when flag is false |
|---|---|
| `contest-tick` cron | reads the flag, returns immediately. No other query. |
| `contest-weekly-create` cron | returns immediately. No contest is created. |
| `GET /api/contests` | `200 {"contests": []}` — empty list, not an error, so the page renders |
| `GET /api/contests/:id` | `404 {"error": "Not found"}` |
| `GET /api/contests/:id/leaderboard` | `404` |
| `POST /api/contests/:id/enroll` | `403 {"error": "Contests are not available right now"}` |
| `POST /api/contests/:id/start` | `403`, same body |
| `POST /api/payments/create-order` with `type: "contest_enrollment"` | `403`, same body |
| Notification queue drain | not drained; rows sit `pending` and are skipped as stale once their due time passes (§7) |
| Frontend `/contests` nav item | hidden when `GET /api/user/dashboard` returns `contests_enabled: false` |

The flag is **not** checked inside `POST /api/exams/attempts/:id/submit`. A contest switched
off mid-run must still let people finish and score. Killing an in-flight exam is the one thing
worse than no contest.

---

## 3. Data model changes

Production runs `DB_SYNC=none`. Every statement below is run by hand against the prod TiDB
cluster. Staging runs `DB_SYNC=alter` and will apply the model edits automatically — which is
the trap: **if the hand-written SQL and the model definition differ, staging and production
diverge silently.** Procedure: land the model edit, let staging `alter` apply it, run
`SHOW CREATE TABLE <t>` on staging, and copy the real definition into the prod migration. Do
not trust the SQL below over what Sequelize actually emitted.

Two landmines this project has already been bitten by, which apply to every statement here:

- **`created_at` / `updated_at` are mandatory on every new table.** `config/database.js` sets
  `timestamps: true, underscored: true, createdAt: 'created_at', updatedAt: 'updated_at'`.
  A table created without those two columns fails on the first INSERT.
- **`DataTypes.UUID` maps to `CHAR(36) BINARY` on MySQL**, not `VARCHAR(36)`. Match it, or
  joins against `users.id` stop using the index.

### 3.1 Additive and safe — new tables

```sql
-- app_settings: see section 2.

-- The reminder queue. One row per (user, contest, reminder kind).
CREATE TABLE notification_queue (
  id           CHAR(36) BINARY NOT NULL,
  user_id      CHAR(36) BINARY NOT NULL,
  contest_id   CHAR(36) BINARY NULL,
  kind         VARCHAR(40) NOT NULL,
  channels     VARCHAR(40) NOT NULL DEFAULT 'inapp',
  due_at       DATETIME    NOT NULL,
  status       ENUM('pending','sending','sent','failed','cancelled') NOT NULL DEFAULT 'pending',
  attempts     INT         NOT NULL DEFAULT 0,
  claimed_at   DATETIME    NULL,
  last_error   VARCHAR(255) NULL,
  payload      JSON        NULL,
  created_at   DATETIME    NOT NULL,
  updated_at   DATETIME    NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_nq_user_contest_kind (user_id, contest_id, kind),
  KEY ix_nq_status_due (status, due_at)
);

-- FCM registration tokens. A table, not a column on users: one user has several
-- devices, and FCM rotates tokens, so a dead token must be deletable on its own.
CREATE TABLE push_tokens (
  id            CHAR(36) BINARY NOT NULL,
  user_id       CHAR(36) BINARY NOT NULL,
  token         VARCHAR(255) NOT NULL,
  platform      ENUM('android','ios','web') NOT NULL DEFAULT 'android',
  last_seen_at  DATETIME NULL,
  created_at    DATETIME NOT NULL,
  updated_at    DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pt_token (token),
  KEY ix_pt_user (user_id)
);
```

`uq_nq_user_contest_kind` is the double-enqueue guard. MySQL treats NULLs as distinct in a
unique index, so it does not constrain rows with `contest_id IS NULL` — contest rows always
carry a `contest_id`, so that is fine, and it deliberately leaves the queue reusable for
non-contest reminders later.

### 3.2 Additive and safe — new columns

```sql
ALTER TABLE contests
  ADD COLUMN paper_status ENUM('pending','generating','ready','failed')
    NOT NULL DEFAULT 'pending',
  ADD COLUMN paper_error  VARCHAR(255) NULL,
  ADD COLUMN auto_created TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE exam_attempts
  ADD COLUMN contest_id CHAR(36) BINARY NULL,
  ADD KEY ix_ea_contest (contest_id);

ALTER TABLE contest_enrollments
  ADD COLUMN time_taken_seconds INT NULL,
  ADD COLUMN submitted_at       DATETIME NULL,
  ADD KEY ix_ce_contest_score (contest_id, score);
```

### 3.3 NOT purely additive — needs a decision each

**(a) A unique constraint on existing data.**

```sql
ALTER TABLE contest_enrollments
  ADD UNIQUE KEY uq_ce_contest_user (contest_id, user_id);
```

Additive only if no duplicate pairs exist. The code uses `findOrCreate`, so there should be
none, but the ALTER fails loudly if there are. Check first:

```sql
SELECT contest_id, user_id, COUNT(*) c FROM contest_enrollments
GROUP BY contest_id, user_id HAVING c > 1;
```

This constraint is load-bearing: it is what makes the free-enrollment endpoint and the paid
Razorpay webhook path safe to run concurrently without a transaction.

**(b) Loosening NOT NULL on `generated_exams.scheduled_exam_id`.**

```sql
ALTER TABLE generated_exams MODIFY COLUMN scheduled_exam_id CHAR(36) BINARY NULL;
```

A contest paper has no `ScheduledExam`. This loosens a constraint, so no existing row breaks,
but it is a column rewrite on TiDB and it weakens an invariant.

The alternative I rejected: create a dummy `ScheduledExam` row owned by the admin user for
each contest. That avoids the ALTER but poisons the submit handler, which does
`ScheduledExam.findOne({ ... include GeneratedExam ... })` and marks it `completed` — the
first person to submit would mark the shared scheduled exam completed for everybody. With a
NULL `scheduled_exam_id` that lookup returns null and the existing `if (scheduled)` guard
already handles it.

**(c) Money: the default enrollment fee.**

```sql
ALTER TABLE contests ALTER COLUMN enrollment_fee SET DEFAULT 0;
UPDATE contests SET enrollment_fee = 0 WHERE status IN ('upcoming','registration_open');
```

Default-value change is metadata-only and safe. The `UPDATE` touches the five sample contests
`backend/config/seed.js` inserts at `enrollment_fee: 11`. The model default in
`models/index.js` changes from `11` to `0` in the same PR. Reasoning in §8.

### 3.4 Rollback

Every statement is reversible by dropping the table, dropping the column, dropping the index,
or restoring the default. `MODIFY COLUMN ... NULL` is reversible only if no NULL rows were
written — so once the contest paper path has run in prod, reverting means deleting those
`generated_exams` rows first. Note that on the migration ticket.

---

## 4. Paper generation — one paper, pre-generated, never cache-collided

### The shape

A contest paper is **one** `generateExamPaper()` call shared by every participant. This is the
cheapest AI shape the platform has, and the one place where "everyone gets the identical
paper" is the requirement rather than the bug it is on the normal exam path.

### But the shared cache key is a fairness hole here

`utils/ai.js` builds the exam cache key as
`exam:<name>:<difficulty>:<language>:<sections>:<+mark>:<-mark>` with a 6-hour TTL and
deliberately excludes weak topics. If any ordinary user generates a JEE / Medium / en /
15-question paper in the six hours before contest generation runs, **the contest silently gets
that user's already-seen paper.** Identical is correct; identical-and-previously-seen-by-some
is not.

Fix, and it is small: add an optional `cacheSalt` to `generateExamPaper`, defaulting to `''`,
appended to the key parts. Contest generation passes `cacheSalt: contest.id`. The contest
paper then has its own cache key — still cached, so a retry after a partial failure does not
pay twice, and it can never collide with an ordinary user's paper in either direction. This is
a backwards-compatible signature addition; no existing caller changes.

### When it is generated

Folded into `contest-tick`, not given its own schedule. On each tick:

> any contest with `status = 'registration_open'`, `scheduled_at` within the next 12 hours,
> and `paper_status = 'pending'` → claim it and generate.

The claim is `UPDATE contests SET paper_status='generating' WHERE id=? AND
paper_status='pending'`, checking affected rows — so a redeploy that overlaps two processes
cannot generate twice. On success: write the `GeneratedExam` row (with NULL
`scheduled_exam_id`), set `generated_exam_id` and `paper_status='ready'`. On failure:
`paper_status='failed'`, `paper_error=<message>`, and the next tick retries from `failed` up
to 3 times before it stops and alerts (a `console.error` with a distinct prefix; that is the
whole alerting budget).

Folding it into the tick rather than a `0 2 * * 0` cron means it self-heals after a restart
and needs no separate wall-clock schedule. A 12-hour lead on a 10:00 start means the first
attempt happens around 22:00 Saturday, with ~24 ticks of retry room before anyone arrives.

### Cost at 1000 users

Per contest, regardless of participant count:

- `TEST_MODE_QUESTIONS=15` shape → 3 sections × 5 questions = **3 Gemini calls**.
- Full JEE shape (90Q) → **6 chunks**, ~33,000 output tokens.
- Gemini 3.5 Flash-Lite free tier: **₹0**. On paid pricing ($2.50/MTok output): **~₹8** for a
  full 90-question contest paper.

So a 1000-participant contest costs ₹8 of AI, not ₹8,000. There is **no LLM call anywhere in
the request path** — `start` reads a row, `submit` scores in JS. The per-attempt AI analysis
(`POST /exams/attempts/:id/analyze`) stays opt-in and user-triggered exactly as it is today;
it is explicitly **not** called for contest attempts by any automation, because that is the one
thing that would turn ₹8 into a per-user bill.

`POST /exams/attempts/:id/translate` is the other per-user AI cost and it writes Hindi back
onto the shared `GeneratedExam` row — for a contest that means one user's translate request
mutates the paper every participant is reading. **Translate must return 403 for contest
attempts while the contest is live.** Generate the contest paper with `language` matching the
contest, or accept English-only for contests in Phase 1.

---

## 5. API contract

All paths are under `/api`. All auth is the existing `Bearer` JWT via `middleware/auth.js`.
`server_time` is returned as an ISO-8601 string on every time-sensitive response so the client
never has to trust its own clock.

### 5.1 `POST /contests/:id/enroll` — new

Auth: `auth`. Body: `{}`.

| Code | Body | When |
|---|---|---|
| 200 | `{ "enrolled": true, "already_enrolled": true, "contest": {...} }` | idempotent re-enroll |
| 201 | `{ "enrolled": true, "contest": {...}, "reminders_queued": 4 }` | first enrollment |
| 403 | `{ "error": "Contests are not available right now" }` | flag false |
| 402 | `{ "error": "This contest requires payment", "enrollment_fee": 11 }` | `enrollment_fee > 0` |
| 404 | `{ "error": "Not found" }` | no contest |
| 409 | `{ "error": "Enrollment is closed" }` | status not `registration_open` |
| 409 | `{ "error": "Contest is full" }` | enrollment count >= `max_participants` |

The 402 is decided from the DB row, never from the request body — the free path can never be
used to skip a fee. When fees turn on, the client is told to go through
`POST /payments/create-order` instead, which is unchanged.

Both this endpoint and the two Razorpay paths in `routes/payments.js` (verify and webhook)
must call **one shared helper**, `enrollUser(contest, user, { payment_id })`, which does the
`findOrCreate` and the reminder enqueue. If the enqueue only lives in one of the three, paid
enrollees get no reminders.

### 5.2 `POST /contests/:id/start` — new

Auth: `auth`. Body: `{}`.

Success `200`:

```json
{
  "attempt_id": "uuid",
  "contest_id": "uuid",
  "exam_data": { "...forCandidate(): answer key stripped..." },
  "started_at": "2026-10-04T04:30:00.000Z",
  "ends_at": "2026-10-04T07:30:00.000Z",
  "server_time": "2026-10-04T04:31:02.000Z",
  "duration_minutes": 180,
  "time_left_seconds": 10738,
  "answers": {},
  "marked": {},
  "tab_switches": 0
}
```

The first five fields plus `answers` / `marked` are **exactly the shape
`POST /exams/:id/start` already returns**, so the existing exam player component renders it
with no changes. `contest_id`, `ends_at`, `server_time` and `time_left_seconds` are the
additions, and the frontend change that consumes them ships in the same PR.

| Code | Body | When |
|---|---|---|
| 403 | `{ "error": "Contests are not available right now" }` | flag false |
| 403 | `{ "error": "You are not enrolled in this contest" }` | no enrollment row |
| 409 | `{ "error": "Contest has not started yet", "starts_at": "..." }` | now < `scheduled_at` |
| 410 | `{ "error": "Contest has ended" }` | now >= `ends_at` |
| 503 | `{ "error": "Contest paper is not ready yet" }` | `paper_status != 'ready'` |

Rules this endpoint enforces:

- **It does not check `user.test_mode`.** That gate exists to cap per-user AI generation
  spend; a contest paper is pre-generated, so there is nothing to cap, and leaving the check
  in means nobody can play.
- **It does not decrement `tests_remaining`.** A contest is not a mock test credit.
- It is idempotent: an existing `in_progress` attempt for this contest is returned, never a
  second one. Same rule the exam start path already learned.
- `time_left_seconds = max(0, min(duration_minutes * 60, (ends_at - now) / 1000))`, computed
  server-side on every call. **Opening late costs you the time you lost.** Nobody gets a full
  clock at T+40m. Refresh returns the same shrinking budget.
- `started_at` is set once, on the first start, and never moved.

### 5.3 `GET /contests/:id/my-attempt` — new

Auth: `auth`. Lets the UI render the right button without guessing or polling `start`.

```json
{
  "enrolled": true,
  "attempt_id": "uuid|null",
  "attempt_status": "in_progress|submitted|null",
  "can_start": false,
  "starts_at": "...", "ends_at": "...", "server_time": "...",
  "paper_ready": true,
  "results_published": false
}
```

The countdown on the contest page is driven by `server_time` vs `starts_at`, computed once at
page load, then ticked locally. It is polled at most once every 30 seconds and not at all once
the attempt is `submitted`.

### 5.4 `PATCH /exams/attempts/:id/progress` — **unchanged, reused as-is**

The autosave/resume that already exists is the contest resume story. It is user-scoped
(`where: { id, user_id }`), it validates keys against `/^\d+-\d+$/`, it caps the key count at
`total_questions`, and it refuses a payload whose keys are all junk rather than wiping saved
answers. All of that is exactly what a contest needs. **No changes.** A refresh, an Android
back gesture, or the OS killing a backgrounded WebView mid-contest resumes from the last
autosave.

One thing to verify in QA, not to change: the `__time_left` the client autosaves is advisory.
`start` recomputes the authoritative budget from `ends_at`, so a client that replays an old
`__time_left` cannot buy itself extra minutes.

### 5.5 `POST /exams/attempts/:id/submit` — **scoring unchanged, two additive response fields**

The scoring loop stays exactly where it is. **The one refactor this design mandates** is
extracting that loop into `backend/utils/scoring.js` as `scoreAttempt(examData, answers)`,
because the force-submit cron (§6) has to score too, and two copies of the
`` `${si}-${qi}` `` loop is precisely how answer keying drifts and breaks scoring silently.
One function, two callers.

Added behaviour when `attempt.contest_id` is set, after the existing update:

1. Write `contest_enrollments.score`, `.attempt_id`, `.time_taken_seconds`, `.submitted_at`.
2. **Suppress the per-attempt result email.** See §9 — 1000 result emails in one minute ends
   the Gmail account.
3. Still create the in-app `Notification`, but with body "results at <time>", not the score.
4. Badges: `checkAndAwardBadges` runs as today.

Response gains two nullable fields:

```json
{ "...existing fields unchanged...",
  "contest_id": "uuid|null",
  "results_available_at": "2026-10-04T07:35:00.000Z|null" }
```

Additive, so nothing breaks, but the frontend reads them to route to a "submitted — results at
X" screen instead of the results page, which would 409. **Both sides in one PR.**

### 5.6 `GET /exams/attempts/:id/results` — one new gate

Today it 409s until `attempt.status === 'submitted'`. That is not enough for a contest: a user
who finishes at minute 2 could fetch the full paper including `correct` and `solution` and hand
the key to a friend who is still writing. New rule:

> if `attempt.contest_id` is set **and** the contest end time has not passed, return
> `409 { "error": "Results unlock when the contest ends", "results_available_at": "..." }`

Same rule for `POST /exams/attempts/:id/translate` — 403 for a contest attempt while live
(§4).

### 5.7 `GET /contests/:id/leaderboard` — changed shape

Currently returns `{ leaderboard: [...] }` and sorts on a column nothing writes. New:

```json
{
  "published": true,
  "publishes_at": "2026-10-04T07:35:00.000Z",
  "participant_count": 412,
  "leaderboard": [ { "rank": 1, "name": "...", "avatar_url": "...",
                     "score": 236, "time_taken_seconds": 8821 } ],
  "me": { "rank": 57, "score": 148 }
}
```

- While `results_published = false`: `published: false`, `leaderboard: []`. **A live
  leaderboard during the contest is not built** — it is both a scale problem and an
  information leak about the paper.
- Sort: `score DESC, time_taken_seconds ASC, submitted_at ASC`. Rank is read from the
  persisted `contest_enrollments.rank`, not recomputed per request.
- `attempt_id` is **removed** from the payload. It currently exposes other users' attempt ids;
  the results endpoint is user-scoped so it is not directly exploitable, but it has no reason
  to be there.
- `me` is present only when the request carries a token.

This is a response shape change. Frontend `Contests()` in `frontend/src/pages/index.jsx` reads
`r.data.leaderboard`, so both sides land in the same PR.

### 5.8 `POST /user/push-token` — new (Phase 4)

Auth: `auth`. Body: `{ "token": "<fcm registration token>", "platform": "android" }`.
`200 { "saved": true }`. Upsert on `token`, setting `user_id` and `last_seen_at` — so a shared
device that changes hands re-points the token to the new user instead of pushing the old user's
contests at them. `400` on a token longer than 255 chars or a platform outside the enum.

### 5.9 Admin — two new

- `POST /admin/contests/:id/generate-paper` — `adminAuth`. Forces a generation attempt now,
  resetting `paper_status` to `pending`. `409` if already `ready`.
- `POST /admin/contests/:id/cancel` — `adminAuth`. Sets `status='cancelled'` and cancels the
  contest's pending queue rows (§7). `409` if the contest is `live` or `completed`.

No admin endpoint for the flag. He asked for SQL; SQL costs zero code and zero attack surface.

---

## 6. Cron design

### The tension, and how it is resolved

The T-1m reminder needs minute-level precision. The contest status cron was moved from every
minute to every 5 minutes precisely because 43,200 runs/month was burning the free TiDB
request-unit quota (`docs/bug-report.md:236`, `docs/unit-economics.md:257` — ~3.6M RU/month,
7% of the 50M quota, for polling empty tables).

Putting it back to `* * * * *` would cost ~1.7M RU/month of pure polling to make four
reminders on four Sundays punctual. That trade is absurd, so:

**A coarse cron that arms in-process timers.** `contest-tick` runs every 10 minutes. When it
finds queue rows due inside the next 10 minutes, it schedules a `setTimeout` for each distinct
due time. The timer fires at the exact second; the DB is not polled while it waits.

Precision is preserved, cost is 4,320 runs/month instead of 43,200. A process restart loses
armed timers — the next tick re-arms from the DB, and the drain query is `due_at <= now`, so
anything missed still sends, just late (and the staleness guard in §7 drops it if it is *too*
late). Rejected alternatives: a dedicated 1-minute cron (10x the RU for nothing), and an
external scheduler (a third always-on service, against the constraint).

### The jobs

Both use `node-cron` in-process, both honour the existing `ENABLE_CRON=false` and the existing
`schedule()` helper in `server.js` — which needs a third `opts` argument added, because these
are wall-clock jobs.

> **Timezone landmine.** The existing crons are interval-based (`*/5`, `0 * * * *`) so the
> server timezone is irrelevant to them. These two are wall-clock, and the Northflank
> container runs UTC. Without `{ timezone: 'Asia/Kolkata' }`, "Sunday 10am" silently becomes
> 15:30 IST. Same family of bug as the `created_at` one. Every new cron expression here
> **must** pass the timezone explicitly.

#### Job A — `contest-tick`, `*/10 * * * *`, `Asia/Kolkata`

Replaces the existing `*/5` contest-status cron entirely. In order, short-circuiting at the
first step:

1. Read `contestsEnabled()` (cached). If false → return. **This is the only query when
   contests are off.**
2. `SELECT * FROM contests WHERE status IN ('registration_open','live')` — a handful of rows.
   Compute every transition in JS, issue an `UPDATE` only for rows that actually change.
   - `registration_open` → `live` when `now >= scheduled_at`
   - `live` → `completed` when `now >= scheduled_at + duration_minutes`
   - (`upcoming` is gone — see Job B.)
3. **Paper prep.** Any `registration_open` contest starting within 12h with
   `paper_status IN ('pending','failed')` and fewer than 3 attempts → claim and generate (§4).
4. **Force-submit.** For any contest that passed its end time within the last 15 minutes:
   find `exam_attempts WHERE contest_id = ? AND status = 'in_progress'`, score each from its
   autosaved answer map using the shared `scoreAttempt()`, mark `status='timed_out'`, write
   the enrollment row. Without this the leaderboard has holes for everyone who closed the tab.
5. **Rank + publish.** For a `completed` contest with `results_published = false` and no
   remaining `in_progress` attempts: one ordered `SELECT` of the enrollments, assign `rank` in
   JS (dense rank on score, tie-break on `time_taken_seconds`), write them back in batches of
   100, set `results_published = true`, enqueue one `contest_result` notification per
   participant.
6. **Queue drain.** Claim and send everything with `due_at <= now`; arm `setTimeout` for
   anything due inside the next 10 minutes (§7).

#### Job B — `contest-weekly-create`, `0 3 * * 1`, `Asia/Kolkata`

Monday 03:00 IST. If the flag is false → return. Otherwise, if no contest already exists with
`scheduled_at` on the coming Sunday, create one:

- `scheduled_at` = coming Sunday 10:00 IST
- `exam_category_id` rotated from a fixed list so it is not always JEE
- `status` = **`registration_open` immediately**, not `upcoming`
- `enrollment_fee` = 0, `auto_created` = 1, `duration_minutes` from `EXAM_CONFIGS`

Why `registration_open` at creation rather than the current "3 days before": it gives 6 days of
enrollment instead of 3, and it deletes an entire status transition — the `upcoming` state and
its cron branch stop existing. Fewer states, fewer bugs. Existing `upcoming` rows from the
seed are migrated by hand or left to expire.

Idempotent by the existence check, so a double-run on a redeploy creates nothing.

### Monthly cost, in rough request units

Using the project's own `~20 RU/query` estimate from `docs/unit-economics.md` against the
50M RU/month TiDB Starter quota.

| Job | Runs/month | Queries/run (steady state) | RU/month | % of quota |
|---|---|---|---|---|
| `contest-tick`, flag **off** | 4,320 | 1 (flag, cached 60s) | ~86,000 | 0.17% |
| `contest-tick`, flag **on**, no contest near | 4,320 | 2 (flag + contests) | ~173,000 | 0.35% |
| `contest-weekly-create` | ~4.3 | 2 | negligible | ~0% |
| Reminder sends, 500 enrollees × 4 kinds | per contest | ~120 batched (50/batch) | ~2,400/contest | ~0% |
| Contest day: 500 participants × ~10 queries each | per contest | — | ~100,000/contest | 0.2% |
| **Total, 4 contests/month, 500 participants each** | | | **~590,000** | **~1.2%** |

For comparison, the 1-minute cron this replaces was ~3.6M RU/month on its own.

The removed `*/5` contest cron gives back ~8,640 runs/month. Net cron footprint after this
design is **lower than today**, despite doing far more.

---

## 7. The notification queue

### Kinds and channel matrix

One constant in `backend/utils/notifications.js`, so the founder can change delivery without a
schema change:

| kind | offset from `scheduled_at` | channels (recommended default) |
|---|---|---|
| `contest_enrolled` | immediate | `email,inapp` |
| `contest_t24h` | −24h | `email,push,inapp` |
| `contest_t1h` | −1h | `push,inapp` |
| `contest_t15m` | −15m | `push,inapp` |
| `contest_t1m` | −1m | `push,inapp` — **ship disabled** |
| `contest_result` | at publish | `push,inapp` (+ `email` for top 10 only) |

**Why email is not on all four.** `backend/utils/email.js` is nodemailer over Gmail SMTP,
~500 messages/day. Emailing all four reminders means 3 of them land on contest day itself:
500 ÷ 3 = **a hard ceiling of ~166 enrollees before Gmail starts rejecting**, and the rejects
would be silent. With the matrix above, contest-day email volume is zero and Saturday's
T-24h send supports ~500 enrollees. This is a deliberate deviation from "push plus email on
all of them"; the `channels` column makes it a one-line change if he disagrees, and the real
fix is a transactional provider (Resend/Brevo free tier, ~3,000/month) before enrollment
passes 150.

### How rows are created

At enrollment, inside `enrollUser()`, **one bulk INSERT of up to 5 rows**. Not a per-minute
scan of the enrollments table — this is the "queue kar dio" the founder asked for, and it is
also the cheap option: the work happens once, at enrollment, not 43,200 times a month.

A row whose computed `due_at` is already in the past is simply not inserted (someone enrolling
at T-30m gets `contest_enrolled`, `contest_t15m`, `contest_t1m`, and no T-24h/T-1h).

`payload` carries what the sender needs without a join: contest title, `scheduled_at`, and the
deep link. So a send is one read of the queue row plus one read of the user's push tokens.

### How rows are claimed without double-sending

Two independent guards.

**At insert:** `uq_nq_user_contest_kind`. A duplicate enqueue — a double-clicked enroll, a
Razorpay webhook arriving after the verify call already enrolled — hits the unique index and
is swallowed. Use `bulkCreate(..., { ignoreDuplicates: true })`.

**At send:**

```sql
UPDATE notification_queue
   SET status = 'sending', claimed_at = NOW(), attempts = attempts + 1
 WHERE id IN (...) AND status = 'pending';
```

Check affected rows; only send for the rows this statement actually claimed. There is one
backend process so contention is near zero, but a Northflank redeploy overlaps the old and new
container for a few seconds, and that is exactly when a herd of reminders is most likely to be
due. The claim makes the overlap harmless.

After a successful send: `status='sent'`. Rows stuck in `sending` for more than 10 minutes
(process died mid-send) are reset to `pending` by the next tick, bounded by `attempts < 3`.

### Failure

- Per-channel: a channel failure does not fail the row if another channel succeeded. Record
  `last_error`, mark `sent`. A user who got the push does not need the email retried.
- All channels failed: leave `pending` for retry, up to `attempts = 3`, then `failed` with
  `last_error`. No exponential backoff — the retry cadence is the 10-minute tick, which is
  fine for a reminder and needs no extra machinery.
- **The staleness guard, which is the important one:** never send a row whose `due_at` is more
  than 20 minutes in the past. Mark it `cancelled` with `last_error='stale'`. Without this, a
  container that was down from 09:30 to 11:00 comes back and blasts "your contest starts in 1
  minute" at everyone for a contest that started an hour ago. `contest_enrolled` and
  `contest_result` are exempt — those are still useful late.
- Email failure is already non-fatal everywhere else in this codebase (`sendMail` no-ops when
  `EMAIL_USER` is unset) and stays that way.

### Cancellation and cleanup

- **Contest cancelled** (`POST /admin/contests/:id/cancel`):
  `UPDATE notification_queue SET status='cancelled' WHERE contest_id=? AND status IN
  ('pending','sending')`, then enqueue one immediate `contest_cancelled` row per enrollee. If
  any enrollment was paid, refunds are manual and out of scope — see §11.
- **Contest rescheduled:** cancel all `pending` rows for the contest and re-enqueue from the
  new `scheduled_at`. Do not try to shift `due_at` in place; the set of applicable kinds
  changes with the new lead time.
- **User un-enrolls:** cancel that user's `pending` rows for that contest.
- **Retention:** the hourly `QuestionCache` purge cron gains one line —
  `DELETE FROM notification_queue WHERE status IN ('sent','cancelled','failed') AND updated_at
  < NOW() - INTERVAL 30 DAY`. Free-tier storage is 5 GiB; a queue that only grows will not
  break it soon, but it will make every drain query slower forever.

---

## 8. Money

**While Razorpay live keys are deferred, `enrollment_fee` is 0 and contests are free.**

`POST /payments/create-order` already refuses to run without keys — it returns
`503 "Payments are temporarily unavailable"` unless `ALLOW_MOCK_PAYMENTS=true`, which must
never be true on a hosted environment. So with live keys deferred, a paid contest is simply
unenterable. A ₹11 contest right now is a contest with zero participants.

Therefore:

- Model default and DB default become `0` (§3.3c).
- `POST /contests/:id/enroll` handles the free path and returns **402 with the fee** whenever
  `enrollment_fee > 0`, checked against the DB row, never the request body.
- When fees turn on, the founder sets `enrollment_fee` on one contest. The free endpoint
  starts 402-ing for it, the client falls back to `POST /payments/create-order`, and the
  existing verify + webhook paths already create the `ContestEnrollment` — they just need to
  call `enrollUser()` instead of `findOrCreate` directly, so reminders get queued for paid
  enrollees too.

**How the flag interacts with money.** `contests_enabled = false` must also block
`POST /payments/create-order` for `type: 'contest_enrollment'` (§2 table). Otherwise a stale
client, or anyone with the contest id, can pay for a contest that is switched off — and
refunding that is manual work with a real person's money at the other end. This is the one
place in this design where "we'll fix it later" is not available.

Contest attempts spend **no** `tests_remaining`. `users.contest_credits` (default 1) is
declared and used by nothing today; it stays unused in this design and is the obvious gate to
wire when fees turn on. Written down here rather than half-implemented.

---

## 9. Fairness and anti-cheat

Everyone gets the same paper at the same time, so the threat model is narrow and concrete.

**The answer key never reaches the browser before submission.** `forCandidate()` in
`backend/routes/exams.js` is reused verbatim — the same allow-list of
`['id','type','question','question_hi','options','options_hi','topic','difficulty','marks','negative']`
that was hardened after `solution_hi` leaked the Hindi worked solution through a deny-list.
Contest start calls it on the shared `GeneratedExam.exam_data` exactly as the exam start does.
Because it is allow-listed, a field the generator adds later cannot leak.

**The key does not reach a fast finisher either.** New in §5.6: contest results 409 until the
contest *ends*, not until the individual submits. Without that, submitting at minute 2 and
reading `correct` for all 90 questions is a two-request cheat. Translate is 403 for the same
window, for the same reason plus the shared-row mutation problem in §4.

**Opening late costs you the lost time.** `time_left_seconds` is
`min(duration, ends_at − now)`, computed server-side on every `start` call. No extensions.
`started_at` is written once.

**Refresh is a non-event.** The existing autosave in `PATCH /exams/attempts/:id/progress` and
the existing `resumeState()` unpacking of `__marked` / `__time_left` do the whole job. The
client's saved `__time_left` is advisory; the server's `ends_at` is authoritative, so replaying
an old autosave cannot buy time.

**Answers stay keyed `"<sectionIndex>-<questionIndex>"`.** Every participant reads the same
`GeneratedExam` row, so the ordering is identical for everyone by construction. This design
does **not** shuffle questions or options per user — shuffling would break that key scheme
silently, which is the documented failure mode, and it is not worth it for a free weekly
contest.

**Tie-break is time, then submission order.** `score DESC, time_taken_seconds ASC,
submitted_at ASC`. Deterministic and computed once at publish.

**Tab switches are recorded, not punished.** `exam_attempts.tab_switches` already exists and
the progress endpoint already stores it. It surfaces to the admin on the leaderboard and
nowhere else. Auto-disqualification on tab switches punishes an incoming phone call.

**What is deliberately not defended:** two people in a room, one account shared across two
devices, a screenshot posted to a Telegram group at minute 3. At zero users with no prize
money, defending those costs more than they cost.

---

## 10. Push notifications

### What the founder has to do, in order

He must do steps 1–5; I cannot.

1. **Create a Firebase project.** console.firebase.google.com → Add project → name it
   `ParikshaPro`. Google Analytics: not needed, skip it.
2. **Add an Android app to it.** Package name must be **exactly `in.parikshapro.app`** — it
   has to match `appId` in `frontend/capacitor.config.json` character for character or FCM
   silently never delivers. App nickname and debug SHA-1 can be left blank for now.
3. **Download `google-services.json`** and put it at
   `frontend/android/app/google-services.json`. (`frontend/android/` exists and is committed,
   so this drops straight in.)
4. **Generate a service-account key.** Firebase console → Project settings → Service accounts
   → *Generate new private key* → downloads a JSON file. **That file is a real secret** —
   anyone holding it can push notifications to every install. It never goes in the repo.
5. **Send me three values from that JSON**, which become Northflank env vars:
   `project_id`, `client_email`, `private_key`.

### What I can do without him

Everything except those five. Specifically: the `push_tokens` table, the token-registration
endpoint, the entire FCM sender, the queue integration, and the Android permission handling
can all be written and merged behind the flag, with the sender no-opping when the env vars are
absent — exactly the pattern `utils/email.js` already uses (`if (!process.env.EMAIL_USER)
{ log and return }`). Phase 4 is therefore not blocked on him; only *delivery* is.

### Backend work

New env vars — and per this project's convention, each goes in **both**
`backend/.env.example` **and** the DEPLOYMENT.md env table:

| Variable | Test | Production | Notes |
|---|---|---|---|
| `FCM_PROJECT_ID` | Firebase project id | same | not secret |
| `FCM_CLIENT_EMAIL` | service account email | same | not secret |
| `FCM_PRIVATE_KEY` | service account private key | same | **secret**; newlines as `\n`, unescape on read |
| `PUSH_ENABLED` | `false` | `true` | belt-and-braces kill switch separate from the contest flag |

**No new npm dependency.** `jsonwebtoken` is already a backend dependency and Node 20 has
global `fetch`, so `backend/utils/push.js` is: sign an RS256 JWT with the service-account key,
exchange it at `https://oauth2.googleapis.com/token` for an access token, cache that token in
memory for 55 minutes, and POST to
`https://fcm.googleapis.com/v1/projects/<id>/messages:send`. Rejected `firebase-admin`: ~40 MB
of `node_modules` in a free-tier container image for an HTTP call this project can already
make.

Token hygiene: when FCM returns `UNREGISTERED` or `INVALID_ARGUMENT` for a token, delete that
`push_tokens` row immediately. Dead tokens accumulate fast on Android and every send to one is
a wasted round trip. Sends are batched, sequential, and capped — no fan-out storm from a single
process.

### App work

- `npm i @capacitor/push-notifications` in `frontend`. **Version check first:** the project has
  `@capacitor/android ^8.5.2` but `@capacitor/cli ^7.6.9`, and the Android CI workflow comment
  says "Capacitor 7's Android project targets JDK 21". Match the plugin major to whatever
  `npx cap sync` actually resolves, or the Gradle build fails in CI, not locally.
- Register for push after login, POST the token to `/user/push-token`, re-POST on the
  `registration` event (FCM rotates tokens).
- **Android 13+ requires the `POST_NOTIFICATIONS` runtime permission.** Ask for it at a moment
  that makes sense — on the contest enrollment success screen, not at app launch. A denied
  prompt at launch is permanent.
- Tapping a notification deep-links to `/contests/:id`. The `payload` column carries the path.

### The CI trap, and it will bite

`.github/workflows/ci.yml` fails the build on any tracked file matching
`AIza[0-9A-Za-z_-]{35}`. **`google-services.json` contains exactly that pattern** — Firebase
Android API keys are `AIza...`. Committing the file as-is turns the secret-scan job red.

It is not a leak: an Android API key is a client identifier, restricted by package name and
signing certificate, and Google documents it as safe to commit. The fix is one path exclusion
on the `git grep`, added **in the same PR as the file**, with a comment saying why:

```
':!frontend/android/app/google-services.json'
```

The `reviewer-security` sign-off on that PR is non-negotiable — it is a change to the secret
scanner, which is the one control that stops a real key from landing.

---

## 11. Scale ceiling

One always-on Northflank free service (one Node process, one thread), TiDB Starter with
`DB_POOL_MAX=5` in production per the DEPLOYMENT.md env table.

The load is not steady — it is two spikes. Everyone starts at 10:00:00 and everyone submits in
the last 90 seconds.

**The start spike.** Each `start` is a session lookup, an enrollment lookup, an attempt
upsert, and a read of the `GeneratedExam` JSON blob. The blob is the problem: a 90-question
paper is ~200 KB of JSON, and parsing it plus running `forCandidate()` over it is CPU on the
single Node thread, done identically N times.

> **Mitigation, and it is the difference between 100 and 1000:** a module-level `Map` caching
> the parsed-and-stripped `forCandidate(exam_data)` for the live contest's single
> `GeneratedExam`, keyed by `generated_exam_id`, with a short TTL. One parse, one strip, N
> responses. The contest is the one case where this is trivially correct, because the paper is
> genuinely identical for everybody.

**The submit spike.** Each submit is ~6 queries plus a scoring pass over 90 questions. The
scoring pass is cheap; re-reading and re-parsing the same paper blob per submit is not — the
same module-level cache covers it.

**Where it breaks, roughly:**

| Concurrent participants | Behaviour |
|---|---|
| up to ~200 | fine, sub-second |
| ~200–500 | start and submit queue behind the 5-connection pool; seconds of latency, everything completes |
| ~500–1000 | pool `acquire: 30000` starts timing out under the submit burst; some submits 500 and the user loses the run |
| above ~1000 | not survivable on this infrastructure |

**Without** the paper cache, divide all of those by roughly four — the parse dominates.

**The signals that reveal it**, in the order they appear:

1. `SequelizeConnectionAcquireTimeoutError` in the Northflank logs. That is the pool, and it is
   the first thing to break.
2. `/api/health/deep` latency climbing during the contest window (UptimeRobot already hits it).
3. `exam_attempts` rows stuck `in_progress` after the force-submit cron has run — means submits
   were failing, not that people quit.
4. Northflank memory climbing across the contest window — the paper cache leaking because its
   TTL never fires.

**Relief valves, in the order to use them, none of which need new infrastructure:**
`max_participants` on the contest row (it already exists and defaults to 10,000 — set it to
500); stagger contest start times by exam category, which the seed data already does by
offsetting each contest an hour or two; raise `DB_POOL_MAX` from 5 (TiDB Starter allows more
than 5 connections — that value is conservative, and the contest window is the reason to test
raising it).

**What I am explicitly refusing to design:** a second always-on service, a worker pool, Redis,
or a queue broker. If contests pass 1000 concurrent participants, the platform has revenue and
the answer is a paid Northflank tier, not a more clever free-tier architecture.

---

## 12. Sequencing

Each phase is independently shippable and independently valuable. **Each phase is one PR**
unless noted. Phase 1 is the largest and is the only one that is uncomfortably big — it is
still one PR, because a half-landed contest play flow is not shippable and splitting it would
leave `master` in exactly the state this document exists to get out of.

### Phase 1 — A contest you can actually play *(one PR)*

Migrations 3.1 (`app_settings` only), 3.2 (contests, exam_attempts, contest_enrollments),
3.3a, 3.3b, 3.3c. `utils/settings.js`. `cacheSalt` in `utils/ai.js`. `scoreAttempt()` extracted
to `utils/scoring.js`. `POST /contests/:id/enroll`, `POST /contests/:id/start`,
`GET /contests/:id/my-attempt`. Contest branches in submit / results / translate. Rewritten
leaderboard. `contest-tick` replacing the old `*/5` cron. Frontend: contest detail page, start
button, reuse of the exam player, post-submit waiting screen, new leaderboard shape.

**Done means:** with the flag on, on staging, a real account can enroll in a hand-created
contest, start it at the scheduled minute, refresh mid-paper and resume, submit, see a locked
leaderboard, and see an unlocked ranked leaderboard after the cron publishes. With the flag
off, `/contests` is empty and every contest endpoint refuses. A second account that never
submits is force-submitted by cron and appears in the ranks.

**Reviewers:** `reviewer-security` is mandatory — this touches auth-gated endpoints, exam
answers and a public endpoint. `reviewer-logic` on the scoring extraction and the rank
tie-break.

### Phase 2 — The weekly automation *(one PR)*

`contest-weekly-create`. Category rotation. Idempotency check. Timezone-correct cron
registration and the `schedule()` helper's `opts` argument.

**Done means:** on staging with the clock advanced (or the cron expression temporarily
loosened), Monday 03:00 IST creates exactly one `registration_open` contest for the coming
Sunday, and a second run creates nothing.

### Phase 3 — The queue, email only *(one PR)*

`notification_queue` table. `enqueueContestReminders()` inside `enrollUser()`. Claim-and-send
drain plus `setTimeout` arming in `contest-tick`. Staleness guard. Cancellation paths. Retention
purge. Email templates: enrollment confirmation and T-24h reminder. Push channels are written
and simply skipped — the channel matrix exists, the push sender is a stub that logs.

**Done means:** enrolling writes 5 queue rows; the T-24h email arrives within a minute of its
due time; killing and restarting the backend mid-window re-arms and still delivers; a cancelled
contest leaves zero `pending` rows; a row whose due time passed 30 minutes ago is `cancelled`,
not sent.

This is where "a contest nobody can play" would have been, if it were sequenced first. It is
third on purpose.

### Phase 4 — Push *(two PRs)*

**4a, backend:** `push_tokens` table, `POST /user/push-token`, `utils/push.js` (JWT →
OAuth token → FCM v1, no new dependency), dead-token cleanup, env vars in `.env.example`
**and** the DEPLOYMENT.md table. Merges and does nothing without the env vars — same no-op
pattern as `utils/email.js`.

**4b, app:** `@capacitor/push-notifications`, `google-services.json`, the CI secret-scan
exclusion, `POST_NOTIFICATIONS` runtime permission, token registration on login, deep link on
tap. `reviewer-security` mandatory (it edits the secret scanner).

4b is blocked on the founder's five steps in §10. 4a is not.

**Done means:** a push lands on a real device at T-1h, tapping it opens `/contests/:id`, and
uninstalling the app removes the token from `push_tokens` on the next failed send.

### Phase 5 — Turn it on

No code. Run the migrations on prod, flip `contests_enabled`, set `max_participants` to 500,
watch the first contest, and write down what broke.

---

## 13. What I am deliberately NOT building

| Not building | Why |
|---|---|
| **Live leaderboard during the contest** | Needs websockets or aggressive polling — a third service or an RU fire. Publish-after-end is correct for fairness anyway. |
| **Any worker pool, Redis, or queue broker** | The constraint is one backend and one free DB. A DB table plus in-process timers does this job at this scale. |
| **Per-user paper variants or question shuffling** | Would break `"<sectionIndex>-<questionIndex>"` answer keying silently, and destroys the one-generation cost model that makes contests affordable. |
| **Automatic prize payout** | Prizes are plan credits handed out by hand for now. Anything that moves money automatically needs a reconciliation story this project does not have. |
| **Automatic refunds on contest cancellation** | Fees are 0. When they are not, this is the first thing to build, before the first paid contest, not after. |
| **Anti-cheat beyond `tab_switches`** | Proctoring, webcam, fullscreen enforcement, IP correlation. At zero users and zero prize money the cost exceeds the loss. |
| **iOS push, web push, SMS, WhatsApp** | One Android Capacitor wrapper exists. iOS needs a $99/yr developer account. WhatsApp Business API needs a paid BSP. |
| **A transactional email provider** | Gmail SMTP holds to ~150 enrollees with the channel matrix in §7. Migrating is a one-file change in `utils/email.js` when it needs to happen; doing it now is work with no user. |
| **Admin UI for the flag** | One SQL statement. A UI for it is a new endpoint, a new permission surface, and a new thing to get wrong. |
| **Multiple contests per Sunday** | The data model allows it (the seed already offsets several). The automation creates one. Add the second when the first one fills. |
| **`users.contest_credits` enforcement** | The column exists and is unused. It is the natural fee gate, and wiring it before there is a fee is guessing. Written down, not half-built. |

---

## 14. The risk

Of everything above, **the thing most likely to go wrong is the first live Sunday at 10:00:00 —
the start spike, not the reminders.** Every participant hits `POST /contests/:id/start` in the
same second, and each response requires parsing the same ~200 KB paper JSON on a single-threaded
Node process behind a 5-connection pool. If the module-level parsed-paper cache is missing,
subtly wrong (wrong key, TTL expiring mid-contest), or bypassed on a code path, 200 people are
enough to make the contest unusable — and the failure looks like "the Start button spins
forever", which reads to a user as the platform being broken, on the one day they were told to
show up.

**The signal that reveals it, in order:** `SequelizeConnectionAcquireTimeoutError` in the
Northflank logs, then `/api/health/deep` latency climbing through the contest window, then
`exam_attempts` rows that never left `in_progress`.

**What to do about it before the first contest:** set `max_participants` to 500 on the first
real contest, run a QA load test that fires 200 concurrent `start` calls against staging, and
watch the log for that one error class. If it appears at 200, the cache is not doing its job
and the fix is in the cache, not the pool.

**The second risk, cheaper but more embarrassing:** a cron registered without
`{ timezone: 'Asia/Kolkata' }`, putting the Sunday contest at 15:30 IST. The signal is
`contests.scheduled_at` in the DB not reading 04:30 UTC. Check it the moment Phase 2 merges,
not the following Sunday.
