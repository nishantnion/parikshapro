# ParikshaPro — bug report

**Date:** 2026-09-26 · **Commit:** `4af7f62` · **Build tested:** production code, run locally
against a throwaway SQLite database, plus read-only checks against live production.

## How this was tested

The previous QA passes missed a lot because nobody ran the application — they read the code
and poked the deployed URL. This pass ran the real server end to end.

There is no MySQL and no Docker on this machine, so the backend was booted against a
throwaway SQLite file using a new QA harness now committed to the repo
(`backend/tests/sqlite-db.js`, `backend/tests/smtp-sink.js`, `npm run qa:server`). Every
route was then exercised with real requests: 40 protected routes tested unauthenticated, all
admin routes tested with a normal user's token, cross-user access attempted on every
user-owned resource, every mutating request replayed two and three times, malformed bodies
sent to every handler, and three complete exams generated with the real Gemini API, answered
and submitted.

**Status column:** *Reproduced* = I made it happen on a running server and have the response.
*Code-confirmed* = I read the line and traced the path, but did not run the UI.

---

## P0 — fix before anyone else uses this

### 1. Any logged-in user can activate the ₹499 plan for free
**Reproduced.** `backend/routes/payments.js:277`

`POST /payments/mock-complete` has auth but no environment gate and no check that the
transaction was created in mock mode. Two requests, zero rupees:

```
POST /payments/create-order   {type:'plan_purchase', plan_id:'elite'}   -> 200, transaction_id
POST /payments/mock-complete  {transaction_id}                           -> 200
GET  /user/profile  ->  plan_type=elite  tests_remaining=10004  expiry=2027-09-26
```

This works with the live Razorpay keys configured, because the route never asks Razorpay
anything. 9,999 AI-generated tests per account, billed to you.

**Fix:** gate on a server-side `const MOCK = !getRazorpay()` and refuse the route entirely
when `NODE_ENV === 'production'`.

### 2. One payment can be redeemed unlimited times
**Reproduced.** `backend/routes/payments.js:202` and `:277`

Neither `/verify` nor `/mock-complete` checks `transaction.status` before calling
`activatePlan()`. Replaying the same `transaction_id`:

```
tests_remaining: 10004 -> 20003 -> 30002
```

A new `Subscription` row each time, for one payment. The Razorpay signature is a deterministic
HMAC, not a one-time nonce, so a real captured request body can be replayed the same way — and
the frontend's own retry-on-timeout can trigger it accidentally.

**Fix:** if `transaction.status === 'success'`, return the recorded result instead of
re-activating.

### 3. A client-supplied flag skips the payment signature check
**Reproduced.** `backend/routes/payments.js:210`

`mock_payment` is read from `req.body`, and when true the signature verification block is
skipped entirely:

```
POST /payments/verify {transaction_id, razorpay_signature:'deadbeef', mock_payment:true}
  -> 200 {"success":true,"message":"Payment verified"}
  -> plan_type: free -> elite
```

Without the flag, a bogus signature is correctly rejected with 400. The flag is the whole hole.

**Fix:** delete `mock_payment` from the destructure; decide mock mode server-side only.

### 4. When the exam timer runs out, every answer is thrown away
**Code-confirmed.** `frontend/src/pages/ExamRoom.jsx:57-68`, `:114`

```js
useEffect(() => {
  timerRef.current = setInterval(() => {
    setTimeLeft(t => { if (t <= 1) { clearInterval(timerRef.current); handleSubmit(true); return 0; } ... });
  }, 1000);
  return () => clearInterval(timerRef.current);
}, []);                                    // <- empty deps
```

`handleSubmit` is a plain function re-created every render (line 114, not memoised). The
interval is created once at mount, so it permanently holds the **first render's**
`handleSubmit`, which closes over `answers = {}` and `tabSwitches = 0`. A student who uses the
full time gets auto-submitted with an empty answers object and scores 0. The attempt is then
marked `submitted` server-side and cannot be retried.

Most students use the full time. This is the worst bug in the app.

**Fix:** keep `answers`/`tabSwitches` in refs updated each render and read them inside the
interval, or `useCallback` `handleSubmit` and put it in the dependency array.

### 5. Refreshing mid-exam destroys the attempt and burns a test credit
**Code-confirmed.** `frontend/src/pages/ExamRoom.jsx:8-9`, `backend/routes/exams.js:202-216`

`attemptId`, `examData` and `answers` live only in React Router's `location.state`. Nothing
is persisted and nothing reaches the server until submit. A refresh, an Android back gesture,
or the OS killing a backgrounded WebView clears it, and ExamRoom renders "NO EXAM DATA". The
credit was already consumed at `/start`, and there is no resume route.

On a mid-range Android phone on 4G during a 60-minute test, this is a normal occurrence.

**Fix:** persist answers to `localStorage` every few seconds plus on `visibilitychange`, and
add a resume path that reloads the in-progress attempt by id.

### 6. Pressing Start twice burns two credits and orphans the first attempt
**Reproduced.** `backend/routes/exams.js:129-228`

After the first call, generation is skipped but the handler still falls through to
`user.decrement('tests_remaining')` and `ExamAttempt.create(...)`. No check for an existing
`in_progress` attempt:

```
start #1 -> attempt a808f1bd   tests_remaining 5 -> 4
start #2 -> attempt e612f800   tests_remaining 4 -> 3   (0.1s, cache hit)
exam_attempts: a808f1bd submitted, e612f800 in_progress forever
```

A double-click or a retry on a slow connection costs the student a test.

**Fix:** return the existing `in_progress` attempt instead of creating and charging again.

### 7. A malformed submit permanently zeroes a real attempt
**Reproduced.** `backend/routes/exams.js:231`

`answers` is destructured with no validation, and the scoring loop indexes it by
`"<section>-<question>"`.

```
POST /attempts/:id/submit {}                  -> 500 "Cannot read properties of undefined (reading '0-0')"
POST /attempts/:id/submit {answers:null}      -> 500 "Cannot read properties of null (reading '0-0')"
POST /attempts/:id/submit {answers:"a string"} -> 200 {"score":0,"skipped":16}   <- attempt closed at 0
```

The third case is the dangerous one: any non-object body silently marks the attempt submitted
with a score of 0, and the real submit afterwards gets `400 Already submitted`. The 500 cases
leave the attempt stuck `in_progress` with no way out.

**Fix:** validate `answers` is a plain object and return 400 otherwise.

### 8. Opening the admin panel white-screens the entire app
**Code-confirmed.** `frontend/src/pages/admin/index.jsx:86`

```js
['Claude AI API', process.env.VITE_ANTHROPIC_KEY ? 'Connected' : 'Using env key']
```

This is a Vite SPA — `vite.config.js` has no `define` and there is no polyfill, so `process`
is undefined in the browser. It throws during render of `AdminOverview`, which is the default
tab, and there is no error boundary anywhere, so the whole React tree unmounts.

Separately, this is a naming footgun: `VITE_*` values are baked into the public bundle, so if
anyone ever sets `VITE_ANTHROPIC_KEY` in Vercel, the Anthropic key ships to every visitor. The
string `VITE_ANTHROPIC_KEY` is already present in the live bundle (no key value — nothing is
leaking today).

**Fix:** delete the line. The backend already knows whether the key is set.

---

## P1 — broken features, fix before launch

| # | What | Where | Status |
|---|---|---|---|
| 9 | **`/admin/stats` always 500s** — `Transaction is not defined`; it's used at line 338 but missing from the import at line 5. Admin Overview never loads. | `routes/misc.js:338` | Reproduced |
| 10 | **`/admin/transactions` always 500s** — `User is not associated to Transaction!`. Admin revenue view is dead. | `routes/misc.js:371` | Reproduced |
| 11 | **`/user/referrals` always 500s** — `User is not associated to Referral!`. The `as: 'referee'` association is never defined. Referrals page is dead. | `routes/misc.js:53`, `models/index.js` | Reproduced |
| 12 | **Free tests for a made-up referral code** — `tests_remaining: referral_code ? 7 : 5` runs before the code is looked up. Signing up with `referral_code:'ANYTHING'` gives 7 tests instead of 5, no referrer credited. | `routes/auth.js:49` | Reproduced |
| 13 | **Email OTP is brute-forceable** — `/auth/verify-email` only has the generic 1000/15min limiter, not `authLimiter`. 40 wrong OTPs in a row, no block. A 6-digit code at ~1000 guesses per 15 min. | `server.js:110`, `routes/auth.js:89` | Reproduced |
| 14 | **The Razorpay webhook can never work** — `express.raw()` is mounted for that path, so `req.body` is a Buffer. The HMAC is computed over `JSON.stringify(<Buffer>)` and `req.body.event` is always `undefined`. Also only `payment.failed` is handled, so a captured payment where the browser closed before `/verify` leaves the user charged with nothing credited and no reconciliation. | `server.js:69`, `routes/payments.js:255` | Code-confirmed |
| 15 | **Private AI study notes are readable by anyone** — `/study/notes/:id` has no auth and no `is_public` filter. Created an AI note as user A, fetched the full content with no token at all. | `routes/misc.js:274` | Reproduced |
| 16 | **Your own study notes never appear** — `/ai-note` saves `is_public: false`, `/study/notes` filters `is_public: true`. Owner's list returns 0 notes. The feature generates notes nobody can ever open. The frontend also fetches `savedNotes` and never renders it. | `routes/misc.js:259`, `pages/index.jsx:687` | Reproduced |
| 17 | **Dashboard "Start" goes nowhere** — navigates to `/exam/${id}`, but only a bare `/exam` route exists, so the catch-all silently redirects to `/dashboard`. No error, nothing happens. | `pages/index.jsx:92`, `App.jsx:83` | Code-confirmed |
| 18 | **Notification "read" has no ownership check** — user B marked user A's notification read, 200. Marking a non-existent id also returns `{"success":true}`. | `routes/misc.js:73` | Reproduced |
| 19 | **Registration 500s and deletes the account if SMTP hiccups** — with the mail server unreachable, every signup returned `500 Could not send verification email` and the user row was rolled back. Gmail SMTP is ~500/day and this is the only signup path. | `routes/auth.js:63-69` | Reproduced |
| 20 | **Submit button can be pushed off-screen with no scrollbar** — the wrapper is `height:100vh; overflow:hidden` and `.exam-body` has an inline `overflow:hidden`, so the `overflow-y:auto` in the mobile media query can never apply (inline style always wins). Long comprehension questions push Next/Prev, Submit and the mobile palette out of reach. | `ExamRoom.jsx:153,180`, `global.css:288` | Code-confirmed |
| 21 | **"Analyze" re-runs the LLM on every click** — `ai_analysis` is stored on the attempt but never reused. Two calls: 2.4s and 2.3s. Unbounded AI cost per click. | `routes/exams.js:396` | Reproduced |
| 22 | **"Show in Hindi" re-translates every time** — two calls: 10.9s and 10.8s. The translation is supposed to persist onto the paper; it doesn't short-circuit. This is the most expensive single AI call in the app and it repeats per view. | `routes/exams.js:355` | Reproduced |

---

## P2 — wrong behaviour, visible to users

| # | What | Where | Status |
|---|---|---|---|
| 23 | **Two users get a byte-identical paper** while the UI promises *"AI generates a unique paper every time • Never repeats"*. The cache key excludes the user and their weak topics, so the personalisation computed just above it is discarded on every cache hit. User 2's paper came back in 0.1s, identical. | `utils/ai.js:147`, `pages/index.jsx:198` | Reproduced |
| 24 | **The question-count selector does nothing.** Asked for 90 questions, got 16. `/schedule` overwrites `num_questions` with `TEST_MODE_QUESTIONS`. The UI gives no hint. | `routes/exams.js:79`, `pages/index.jsx:225` | Reproduced |
| 25 | **"Full Paper (75Q)" is wrong for every exam** — the UI reads `exam.sections_config`, the API sends `sections`. Also no `icon` and no `color`, so the picker renders a blank icon and `border: 2px solid undefined`. | `pages/index.jsx:147` vs `routes/exams.js:40` | Reproduced |
| 26 | **A "start now" exam is saved as `pending`** — the status is derived from the raw `scheduled_at` (undefined → `Invalid Date`, every comparison false) instead of the defaulted date. Shows wrong until the 5-minute cron fixes it. | `routes/exams.js:83` | Reproduced |
| 27 | **Any garbage vote value counts as a downvote** — `vote === 'up' ? 'upvotes' : 'downvotes'`, so `{vote:'sideways'}` → 200 and downvotes increments. `{}` → 500 `notNull Violation`. | `routes/misc.js:220` | Reproduced |
| 28 | **Contests take money and cannot be played.** There is no endpoint to generate or take a contest paper anywhere; `contests.generated_exam_id` is never set, enrollment score/rank are never written, the leaderboard is always empty. Five contests are seeded live and enrollment charges ₹13. | `routes/misc.js:103`, `routes/exams.js` | Code-confirmed |
| 29 | **You can pay to enroll in a contest that doesn't exist** — `contest_id` is never validated; a real Razorpay order for ₹13 was created for `contest_id:'this-contest-does-not-exist'`. The fee is also hardcoded to ₹11 and ignores the contest's own `enrollment_fee`. | `routes/payments.js:139` | Reproduced |
| 30 | **`/payments/verify` leaks raw internals** — an empty body returns `500 {"error":"WHERE parameter \"id\" has invalid \"undefined\" value"}`. Several handlers return `err.message` straight to the client. | `routes/payments.js:250` | Reproduced |
| 31 | **Login timing reveals whether an email is registered** — the message is identical, but an unknown email returns in ~0.7s and a known one in ~2.0s, because `bcrypt.compare` only runs when the user exists. | `routes/auth.js:140` | Measured live |
| 32 | **Frontend has no security headers** — no CSP, `X-Frame-Options`, `X-Content-Type-Options` or `Referrer-Policy` on `parikshapro.vercel.app`; `vercel.json` has no `headers` block. The page that holds JWTs and embeds Razorpay checkout can be framed by any site. | `frontend/vercel.json` | Measured live |
| 33 | **`/api/health` never touches the database** — UptimeRobot polls it every 5 minutes as the only alert. If TiDB dies, every real endpoint 500s while health keeps returning 200 and no alert fires. | `server.js:133` | Code-confirmed |
| 34 | **Android hardware back during an exam does nothing** — `native.js` dispatches `android-back-during-exam` and nothing anywhere listens for it. | `native.js:16`, `ExamRoom.jsx` | Code-confirmed |
| 35 | **Streak only increments on login** — a user with a 30-day refresh token who never logs out never increases their streak. It's displayed in three places. | `routes/auth.js:146` | Code-confirmed |
| 36 | **Question palette buttons are 34px** with 5px gaps, 8 across on a 360px screen — under the 40px touch minimum, and it's the main navigation during a timed test. | `global.css:194` | Code-confirmed |
| 37 | **No double-submit guards** on forum post/reply/vote and on admin create-contest/save-user, unlike the rest of the app. A double tap on 4G creates duplicates. | `pages/index.jsx:785`, `admin/index.jsx:201,369` | Code-confirmed |
| 38 | **Exam picker has no error state** — `examAPI.categories().then(...)` with no `.catch()`. If the call fails, "Choose Exam" is permanently blank with no message and no retry. | `pages/index.jsx:144` | Code-confirmed |
| 39 | **NDA scores against a wrong denominator** — `total_marks` is an INTEGER column but NDA's marking is 2.5/question, so an odd question count truncates the max score while per-question scoring uses the exact float. | `models/index.js:65`, `routes/exams.js:12` | Code-confirmed |
| 40 | **Forum replies aren't sorted by upvotes** — the `order` sits inside the include without `separate: true`, so the generated SQL has no ORDER BY for the joined rows. Best answers don't come first. | `routes/misc.js:191` | Code-confirmed |
| 41 | **`/forgot-password` and `/resend-otp` don't validate the email** — unlike register and login — and pass it straight to `sendMail({to})`. Combined with nodemailer 8.0.7, which has open CRLF/header-injection advisories (11 npm audit findings, fixed in 10.0.10). | `routes/auth.js:116,199` | Code-confirmed |

---

## P3 — notes

- **Billing page advertises things that don't exist:** "1-on-1 doubt support", "Contest entries
  (5 free)", "Leaderboard & rank comparison". (`pages/index.jsx:1128,1153,1168`)
- **Plan ladder is incoherent:** Semester ₹59 for 15 tests / 60 days is worse per test than
  Monthly ₹49 for 20 / 30, yet `PLAN_RANK` calls it an upgrade.
- **Dead config:** `ADMIN_SECRET` is documented in two places and read by no code.
  `UPLOAD_DIR` / `MAX_FILE_SIZE` are documented but there is no upload code (no multer).
  `VITE_RAZORPAY_KEY` is documented for the frontend but never read — the key comes from the
  backend per order, which is the safer pattern; the doc is just wrong.
- **Docs drift:** `AI_CHUNK_SIZE`, `AI_MAX_PARALLEL` and `GEMINI_MODEL` are read by the code
  and in `.env.example`, but missing from the DEPLOYMENT.md table — and they're the knobs that
  control how fast the Gemini quota burns.
- **Unawarded badges:** `ambassador` is shown in the UI and never awarded; `speedster` exists
  in the enum and nowhere else.
- **`exam_categories` table is seeded and never read** — categories come from a hardcoded
  `EXAM_CONFIGS` object.
- **`users.google_id` column exists** with no Google login route, SDK or UI.
- **API disables CSP outright** (`helmet({contentSecurityPolicy: false})`) — low impact for a
  JSON API, but it's the one default actively turned off.
- **Contest cron runs every minute** — ~43,200 runs/month against the free TiDB request-unit
  quota for a feature that can't be played yet.

---

## Checked and found correct

Worth stating, so this list is trusted rather than feared:

- **Scoring maths is right.** 5 correct + 4 wrong + 6 blank on an IBPS paper (1 / −0.25):
  expected 4.00, got 4.00; correct/wrong/skipped counts and the 27% all matched exactly. An
  all-wrong paper clamps to 0 rather than going negative — deliberate, worth knowing.
- **No IDOR on exam data.** User B was refused on every one of A's attempts, results,
  translate, analyze, scheduled exam and start — 403/404 each time.
- **Admin routes are properly gated.** All 10 returned 403 to a normal user's valid token.
- **No self-escalation via `PUT /user/profile`.** Attempting to set `role`, `plan_type`,
  `tests_remaining`, `is_verified` and `email` changed none of them.
- **38 of 40 protected routes correctly return 401 without a token** (the two exceptions are
  the study-notes routes above).
- **JWT handling is sound** — forged signature, expired token, garbage token, empty bearer and
  a refresh token used as an access token were all rejected with 401.
- **Login error messages don't distinguish unknown email from wrong password** (only the
  timing does — #31).
- **CORS correctly refuses a foreign origin** and allows the real one.
- **Rate limiting genuinely enforces** — the auth limiter blocked during testing with correct
  `x-ratelimit-*` headers.
- **Stored XSS isn't exploitable** — `<script>` payloads are stored raw, but there is no
  `dangerouslySetInnerHTML` anywhere, so React escapes on render. Still validate on input.
- **No `createdAt`/`created_at` mismatches remain** in any response checked.
- **Each generated exam row belongs to exactly one user** — the paper *content* is shared via
  the cache, but no cross-user row contamination.
- **Production is up** — 22h uptime, TLS valid to 2026-12-13, http→https 301, no mixed
  content, and no secret values in the deployed bundle.

---

## Suggested order

1. **#1, #2, #3** — payments. One afternoon. Nothing else matters while these are open.
2. **#4, #7, #5, #6** — exam integrity. This is the promise to the student.
3. **#8, #9, #10, #11** — four one-line fixes that bring back four dead screens.
4. **#12, #13, #19** — payments reconciliation, OTP brute force, signup fragility.
5. Everything else in the P1 table, then P2.

Items #1-#3 and #8-#11 are each a few lines. The P0 list is genuinely small in code terms —
it's the consequences that are large.

---

# Addendum — founder's own UI session, 2026-09-26 evening

The pass above was API-level and code-level. It did not drive the actual UI, and the founder's
screenshots found things it could not have. Everything below is confirmed in code.

## The one that matters most

### 42. [P0] Every correct answer is sent to the browser before the exam starts
`backend/routes/exams.js:129` → `exam_data`

`POST /exams/:id/start` returns the full paper including, for every question, `correct` **and**
`solution`. Confirmed from a real generated paper:

```
question fields: type, question, options, correct, topic, difficulty, solution, id, marks, negative
```

So the answer key sits in the network tab, in `location.state`, and in memory, from the moment
the exam opens. Blocking right-click, copy and F12 is decoration on top of this — anyone who
opens devtools once scores 100%, and on the Android build a `chrome://inspect` session does the
same.

This also makes the leaderboard and any ranking meaningless the day someone notices.

**Fix:** strip `correct` and `solution` from the payload at `/start`, and return them only
from `/attempts/:id/results` after submission. The scoring already happens server-side, so
nothing else has to change.

## What the screenshots confirmed

| # | What | Where |
|---|---|---|
| 43 | **"Claude" is visible to students in four places** — "Claude is creating unique questions", "Claude will analyze your performance", "Powered by Claude • Always online", and the admin status row. Your users should never see your vendor's name. | `pages/index.jsx:192,526,923`, `admin/index.jsx:86` |
| 44 | **Loading message uses a success toast** — `toast.success('🤖 Generating your exam with AI...')` renders a green tick next to a message that says the work is still happening, and it never dismisses on completion. | `pages/index.jsx:161` |
| 45 | **Reply button isn't disabled, and each tap stacks a toast** — three taps produced three replies and ten "Reply posted!" toasts on screen at once. Same for Post/vote. | `pages/index.jsx:800,842` |
| 46 | **Vote counts disagree between list and detail** — `vote()` updates the `posts` array but never the open `selected` post, so the detail view keeps showing stale numbers (list said 👍12, detail said 👍4). | `pages/index.jsx:809` |
| 47 | **Downvotes can go negative** — the UI showed `👎 -1`. `post.decrement('downvotes')` runs when a vote is switched with no floor at zero. | `routes/misc.js:229` |
| 48 | **Reply count is stale** — the backend does increment it, but after posting a reply the open post is never refetched, so the header still said "0 replies" with two replies visible below it. | `pages/index.jsx:800` |
| 49 | **AI Analysis regenerates on every visit instead of showing the saved one** — this is #21, and it is exactly what burns tokens. The founder's words: *"ek baar koi AI analysis kar deta hai to wo history mein rehna chahiye, baar baar generate kara ke — haan token kharab kar rahe."* | `routes/exams.js:396`, `pages/index.jsx:526` |
| 50 | **Results page wastes the left half of a phone screen** — the score stats render in a narrow right-hand column with a large empty area beside them. | results layout, `pages/index.jsx` |
| 51 | **Contest title reflows when you switch tabs** — "PARIKSHAPRO / GRAND CONTEST" on Upcoming becomes "PARIKSHAPRO GRAND / CONTEST" on Leaderboard, because the page scrollbar appears and changes the available width. | contests header |
| 52 | **`← Back` and `Send ↵` use raw text arrows** that render as stray glyphs on Android. | `pages/index.jsx:815,956` |
| 53 | **Contest leaderboard says "No results yet" and always will** — confirms #28: there is no way to play a contest, and it still charges ₹11. | contests |
| 54 | **Too many notifications** — two per test (scheduled + result), plus welcome, badges and referrals, with no grouping, no "mark all read", and no preference. Four tests produced a wall of them. | `routes/exams.js:88,285` |

## Anti-cheat — what is actually implemented

All of it is in `frontend/src/pages/ExamRoom.jsx:24-54`, client-side only:

1. **Tab / app switch detection** — `visibilitychange` increments a counter, warns at 1, 2 and 3
   ("Do not switch tabs!"), and after 3 shows "attempt is flagged". The count is sent as
   `tab_switches` on submit and stored. **Nothing acts on it** — no score penalty, no review
   flag, no admin view.
2. **Right-click disabled** (`contextmenu`).
3. **Copy disabled** (`copy`).
4. **Ctrl/Cmd + C, V, A, P blocked.**
5. **F12 blocked.**

That is the entire list. Points 2-5 stop a casual user and nobody else — devtools still opens
from the menu or with Ctrl+Shift+I, which isn't blocked. And none of it matters while #42
stands.

### Screenshots

- **Web:** cannot be blocked. No browser API exists for it. Anything claiming otherwise is
  false.
- **Android app:** yes, and it's a real fix. `getWindow().setFlags(FLAG_SECURE, FLAG_SECURE)`
  in `MainActivity` makes screenshots come out **blank**, blocks screen recording, and also
  hides the app's preview in the recents switcher. Best applied only while an exam is open, so
  users can still screenshot their results to share — which you want them to do.
- **iOS:** cannot be blocked, only detected after the fact.

**Worth being honest about:** a determined cheat uses a second phone to photograph the screen,
and nothing stops that. Anti-cheat here is about raising effort, not making it impossible. The
one genuinely serious hole is #42, and it is also the easiest to close.
