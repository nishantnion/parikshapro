# First-run onboarding — spec and copy

**Date:** 2026-09-30 · **Author:** CMO · **Scope:** the screens a student sees between signup
and the dashboard, plus the empty states they land in afterwards.

This is a copy and behaviour spec. No application code here. Every claim in Section 3 traces to
a line in Section 1. If you change the code, re-check Section 1 before you change the copy.

---

## 1. What is true today

Read from source on `feat/push-app` at 2026-09-30. `docs/bug-report.md` is from 2026-09-26 and
several things in it have since been fixed — where that matters it is noted.

### Exams and generation

| Fact | Where |
|---|---|
| 11 exams: JEE Main, JEE Advanced, NEET UG, UPSC CSE Prelims, IBPS PO, SSC CGL, GATE CS, NDA, RRB NTPC, CAT, CUET UG. Each has its own sections, question counts, duration and marking scheme. | `backend/routes/exams.js:42-65` |
| Marking is per-exam and includes negative marks — e.g. IBPS +1/−0.25, SSC +2/−0.5, JEE +4/−1, UPSC +2/−0.67. | `backend/routes/exams.js:42-65` |
| **Exam generation is allow-listed.** `users.test_mode` defaults to `false`; both `/exams/schedule` and `/exams/:id/start` return 403 without it. A brand-new signup cannot generate or take a test at all. | `backend/models/index.js:22`, `backend/routes/exams.js:89-91`, `:167` |
| Every generated paper is 15 questions regardless of what the user picked — `TEST_MODE_QUESTIONS` overwrites `num_questions`. The New Test screen now says so honestly. | `backend/routes/exams.js:10`, `:109`; `frontend/src/pages/index.jsx:20,286-302` |
| Paper duration is scaled to the question count, so it is 10–30 minutes depending on the exam, not the full 60–300. | `backend/routes/exams.js:227` |
| **Papers are not unique per student.** The cache key is `exam:<name>:<difficulty>:<language>:<sections>:<+mark>:<−mark>` — it excludes the user id and excludes `weakTopics`. Two users picking the same exam and difficulty inside the 6-hour TTL get a byte-identical paper. | `backend/utils/ai.js:147-157`, TTL at `:15` |
| Weak topics **are** computed from the student's submitted attempts and **are** passed to the generator — but on a cache hit the generator is never called, so the personalisation is discarded. | `backend/routes/exams.js:194-204`, `:219`; `backend/utils/ai.js:153-157` |
| "AI-Based" difficulty is real but crude: it averages the last 5 percentages and picks Easy/Medium/Hard. | `backend/routes/exams.js:182-188`, `backend/utils/ai.js:379-385` |

### Taking a test — this part is genuinely good

| Fact | Where |
|---|---|
| The answer key and worked solutions are **stripped** from the paper sent to the browser at `/start`, via an allow-list of candidate-visible fields. Solutions come back only from `/results`, and only after submit. | `backend/routes/exams.js:31-40`, `:266`, `:430` |
| Answers, marked-for-review flags and the remaining time are autosaved to the server, and mirrored to `localStorage` on the device. | `backend/routes/exams.js:285-329`; `frontend/src/pages/ExamRoom.jsx:12-13,139-142` |
| Server autosave runs every 15 seconds. | `frontend/src/pages/ExamRoom.jsx:142` |
| `/start` returns whatever was autosaved, so reopening an interrupted test resumes at the same question with the clock where it stopped. | `backend/routes/exams.js:14-19`, `:242-245`, `:272` |
| A second Start does not create a second attempt or charge a second credit — the in-progress attempt is returned. | `backend/routes/exams.js:242-262` |
| Scoring applies the exam's real negative marking, counts correct/wrong/skipped, and clamps the total at 0 rather than going negative. QA verified the maths. | `backend/routes/exams.js:355-375`; `docs/bug-report.md` "Checked and found correct" |
| Every answer is stored with its **topic** and **section**. | `backend/routes/exams.js:366-370` |

### After a test

| Fact | Where |
|---|---|
| Results show score, percentage, correct/wrong/skipped, accuracy, time taken, a section-wise bar chart, weak topics and strong topics. | `frontend/src/pages/index.jsx:451-538` |
| The Review tab shows every question, the student's answer, the correct option and a worked solution. | `frontend/src/pages/index.jsx:549-575` |
| AI analysis is generated on demand and **stored** — a second visit reads the saved one instead of paying again. | `backend/routes/exams.js:527` |
| `national_avg` and `better_than_percent` are computed live across all submitted attempts, and fall back to hardcoded 55 / 50 when there is no data. With almost no users these numbers are noise. | `backend/routes/exams.js:435-445` |

### What a brand-new signup *can* actually use

| Fact | Where |
|---|---|
| **AI Tutor chat** — works for any logged-in user, no `test_mode` gate, no plan gate, no credit cost. Rate-limited to 5 requests/minute. Conversation is not persisted; a refresh loses it. | `backend/routes/misc.js:318-331`; `backend/server.js:107,117`; `frontend/src/pages/index.jsx:1002-1068` |
| **AI Study Notes** — any topic, any exam. Returns summary, key concepts, formulas, exam tips, common mistakes, practice questions, memory tricks. Saved to the account and re-openable. Same 5/min limit. | `backend/routes/misc.js:294-314`, `:269`, `backend/utils/ai.js:327-359`; `frontend/src/pages/index.jsx:802-817` |
| **Forum** — posts, replies, votes all work. | `backend/routes/misc.js:160-260` |
| Signup gives 5 test credits, or 7 with a valid referral code. A made-up code no longer grants the bonus. Credits are useless until `test_mode` is on. | `backend/routes/auth.js:50-59` |
| A welcome notification is created at signup, so the notifications list is never actually empty for a new user. | `backend/routes/auth.js:76` |

### Money

| Fact | Where |
|---|---|
| Plans: Starter ₹9/5 tests/30d, Monthly ₹49/20/30d, Semester ₹59/15/60d, Annual ₹299/100/365d, Elite ₹499/9999/365d. No GST is charged (not GST-registered yet): the listed price is the price paid. | `backend/routes/payments.js:33-39`, GST in `backend/utils/tax.js` |
| **Nothing is purchasable.** Razorpay live keys are deliberately deferred; with no keys and `ALLOW_MOCK_PAYMENTS` off, `/payments/create-order` returns 503 "Payments are temporarily unavailable". | `backend/routes/payments.js:26`, `:218-221` |
| The Billing page still lists "Leaderboard & rank comparison" (monthly), "Contest entries (5 free)" (annual), "1-on-1 doubt support" and "Unlimited contest entries" (elite). None of these exist. | `frontend/src/pages/index.jsx:1236,1261,1276,1275` |
| Contests can be listed and paid for, but **cannot be played** — no endpoint hands an enrolled candidate a contest paper; `contests.generated_exam_id` is never written; the leaderboard is permanently empty. | `backend/routes/misc.js:103-155`; no counterpart in `backend/routes/exams.js` |

### Two copy bugs that block this work

1. **The New Test screen still says "AI generates a unique paper every time • Never repeats."**
   Flatly false — see the cache key above. `frontend/src/pages/index.jsx:245`.
2. **A locked account is told to buy something.** The `test_mode` gate returns **403**; "no
   tests remaining" returns **402**. The New Test screen maps 403 to *"No tests remaining.
   Please buy a plan to continue."* So the one error a brand-new user is guaranteed to hit tells
   them to pay — for a product that cannot take payment. `frontend/src/pages/index.jsx:213`
   vs `backend/routes/exams.js:89-91`.

### Schema

`users` has **no** onboarding flag. Columns are `id, name, email, password_hash, avatar_url,
preferred_language, target_exams, plan_type, plan_expiry, tests_remaining, contest_credits,
referral_code, referred_by, is_verified, test_mode, otp, otp_expires, role, streak, last_active,
total_tests, google_id, refresh_token, reset_token, reset_token_expires`
(`backend/models/index.js:5-33`). One is needed — see Section 4.

---

## 2. The honest wedge

**The differentiator is thin right now, and it is not the AI.** Every competitor generates or
licenses questions; to an aspirant, "AI-generated" reads as *possibly wrong*, and we have no
content review to argue otherwise. What ParikshaPro does better than the free-mock sites today is
narrower and more boring: **a test that does not punish you for having a cheap phone and bad
network.** Answers save to the device immediately and to the server every 15 seconds, the clock
is saved with them, and reopening a dead session puts you back on the same question — most free
mock sites lose the attempt outright. Second: **every finished paper comes back as a topic-level
diagnosis** — section chart, weak-topic list, and a worked solution for every question — because
each answer is stored with its topic and section. Third: **an AI tutor and an AI notes generator
that a free account can use immediately, with no credit cost.** That is the entire honest list.
Against Testbook and Adda247 we have no previous-year papers, no verified solutions, no real
cohort to rank against, no live contests, and no teachers — and, right now, no ability to sell.
So the onboarding must not try to out-feature them. It should make one keepable promise about
what happens after a test, one about not losing your work, and then be straight about the fact
that tests are not switched on yet.

---

## 3. The screens

**Three screens. Why three:** one screen to make the promise the product can keep (what a
finished test gives you), one to remove the fear that actually stops this audience from starting
a 30-minute timed test on a phone, and one that has to exist because the main action is locked
and pretending otherwise would break the first two. A fourth screen would have to be about
contests, leaderboards or plans — all three of which are claims we cannot make. There is no
"choose your exam" screen because `target_exams` is already collected during registration
(`frontend/src/pages/Auth.jsx:187-196`); asking again is a tax, not onboarding.

Copy is English only — `MULTI_LANGUAGE` is `false` (`frontend/src/config.js:8`).

Write the exact strings below. Do not add a third bullet to make a screen look fuller.

---

### Screen 1 of 3

**Its one job:** give the student the reason to come back after their first test.

- **Headline:** `Find out exactly which topics cost you marks`
- **Body:** `Every paper is scored the way your real exam scores it, negative marking included. Then you get the breakdown — section by section, topic by topic, and a worked solution for every question you missed.`
- **Sub-line (small, under the body):** `JEE · NEET · UPSC · SSC · IBPS · GATE · CAT · CUET · NDA · RRB`
- **Primary button:** `Next`
- **Secondary (top-right, small):** `Skip`
- **What it looks like:** Full-screen, centred, no sidebar; headline, two lines of body, a
  wrapped row of the ten exam names as small chips, one primary button at the bottom, and a
  three-dot progress indicator above it.

---

### Screen 2 of 3

**Its one job:** remove the reason people abandon a timed test on a mid-range phone.

- **Headline:** `Your test survives your phone`
- **Body:** `Answers save to your phone as you tap them, and to our servers every 15 seconds — along with the clock. If the app closes, the call comes, or the battery dies, open the test again and you are back on the same question with the same time left.`
- **Primary button:** `Next`
- **Secondary (top-right, small):** `Skip`
- **What it looks like:** Same layout as Screen 1. No illustration needed; if one is wanted, a
  single phone outline with a progress bar is enough.

---

### Screen 3 of 3

**Its one job:** tell the truth about the locked main action, and hand the student something
that actually works instead.

- **Headline:** `Mock tests aren't open on your account yet`
- **Body:** `We're switching on test generation account by account while we get the question quality right. When yours is on, this notice disappears from your dashboard and New Test starts working. Two things are already open and cost you nothing: Tutor, for any doubt in any subject, and Study Notes, which writes you a summary, the formulas and practice questions for any topic you name.`
- **Primary button:** `Ask the Tutor a question` → `/ai-tutor`
- **Secondary button:** `Go to my dashboard` → `/dashboard`
- **What it looks like:** Same layout; the two open features as two tappable cards above the
  buttons (`Tutor — ask anything, any time` / `Study Notes — any topic, in seconds`), each
  navigating to `/ai-tutor` and `/study` respectively.

> **Dependency:** the sentence *"this notice disappears from your dashboard"* is only true once
> the locked-state banner in Section 5 ships. Ship them together, or cut that clause.

### Skip behaviour

- `Skip` appears on Screens 1 and 2 only. It jumps to **Screen 3** — not to the dashboard.
  Screen 3 is the one screen carrying information the student cannot get anywhere else in the
  app, so it is not skippable.
- Screen 3 has no Skip. Both of its buttons are exits and both complete onboarding.
- Back navigation between screens is allowed (Android hardware back on Screens 2–3 goes to the
  previous screen; on Screen 1 it does nothing — do not let it drop the user to `/login`).

### Does it show again?

No. Once complete, never again for that account, on any device. A student who force-quits
mid-onboarding sees it again at next login, starting from Screen 1.

---

## 4. Where it fits

### Route

`/welcome` — protected, **no** `AppLayout` (no sidebar, no mobile topbar), same wrapper shape as
`/exam` in `frontend/src/App.jsx`.

### Schema change

`users` has no onboarding flag. Add one. Production runs `DB_SYNC=none`, so this is a deliberate
migration, run against the staging cluster first:

```sql
ALTER TABLE users ADD COLUMN onboarded_at DATETIME NULL DEFAULT NULL;

-- Backfill so existing accounts never see first-run onboarding.
UPDATE users SET onboarded_at = NOW() WHERE onboarded_at IS NULL;
```

Sequelize model attribute (`backend/models/index.js`, in the `User` definition, snake_case per
project convention):

```js
onboarded_at: { type: DataTypes.DATE, defaultValue: null },
```

### API

- `POST /api/user/onboarding-complete` — auth required, no body. Sets `onboarded_at = NOW()`
  only if it is currently null, returns `{ user }`. Idempotent; a second call is a no-op 200.
- **`test_mode` and `onboarded_at` must be added to the user object returned by `/auth/login`
  and `/auth/register`.** Today `/auth/login` returns a hand-built subset that includes neither
  (`backend/routes/auth.js:163-175`), and `/auth/register` returns an even smaller one
  (`:80-84`). `/auth/me` returns the full row and already carries both
  (`backend/routes/auth.js:251`, `backend/middleware/auth.js:9-11`) — so the alternative is for
  the gate to call `refreshUser()` first. Adding the two fields to the login/register payloads is
  cheaper and removes a round trip on the slowest moment in the app.

### Trigger

1. **Primary path.** After OTP verification succeeds, `Register` currently navigates to
   `/dashboard` (`frontend/src/pages/Auth.jsx:149`). Change that destination to `/welcome`.
2. **Backstop.** In `ProtectedRoute`, if `user.onboarded_at` is null and the current path is not
   `/welcome` or `/exam`, redirect to `/welcome`. This catches a student who closed the app
   during OTP, or who signed up on one device and logged in on another.
3. **Guard the other way.** If `user.onboarded_at` is set and the path is `/welcome`, redirect
   to `/dashboard`. Nobody reaches this screen twice, including by typing the URL.

### What marks it complete

`POST /api/user/onboarding-complete`, fired when the student leaves Screen 3 by either button.
Navigate optimistically — do not block the transition on the response. If the call fails the
student sees onboarding once more at next login, which is an acceptable failure mode; a
spinner on the last screen of onboarding is not.

Do **not** mark complete on Skip from Screens 1–2 — Skip goes to Screen 3, which is where
completion happens.

### What a returning user sees

Nothing. Straight to `/dashboard`. Their first-run state is carried by the empty states in
Section 5 and the locked-state banner, both of which are permanent parts of the app, not a
one-time flow.

---

## 5. Empty states

These are what a new student actually stares at, and most of them are unwritten. All of them
branch on `user.test_mode`, which `/auth/me` already returns.

### 5.1 Locked-state banner — new, and everything else depends on it

Shown on `/dashboard` (top, above the stat cards) and on `/schedule` (replacing the page
sub-line) whenever `user.test_mode` is falsy. Hidden entirely once it is true.

- **Text:** `Mock tests aren't open on your account yet. We're switching them on in batches. Tutor and Study Notes are open now.`
- **Inline link:** `Ask the Tutor →` → `/ai-tutor`
- **Looks like:** a single-line info bar in the accent colour at 8% opacity, wrapping to two
  lines on a 360px screen. Not dismissible — it is the answer to "why doesn't the button work".

While it is showing, the **New Test** button on the dashboard and the **Generate & Start** button
on `/schedule` should be disabled rather than clickable-then-failing, with the same reason
displayed. This is what makes Screen 3's promise literally true.

### 5.2 Dashboard → "Recent Tests", no attempts

Replaces `frontend/src/pages/index.jsx:142-148`.

**Locked (`test_mode` falsy):**
- **Title:** `No tests yet`
- **Body:** `Test generation isn't open on your account yet. In the meantime, the Tutor knows your exam — ask it anything.`
- **Button:** `Ask the Tutor` → `/ai-tutor`

**Open (`test_mode` true):**
- **Title:** `No tests yet`
- **Body:** `Your first mock is 15 questions, scored with your exam's real marking. You'll get a topic-by-topic breakdown at the end.`
- **Button:** `Start your first test` → `/schedule`

### 5.3 Dashboard → "Upcoming Tests", none scheduled

Replaces `frontend/src/pages/index.jsx:115-120`.

**Locked:**
- **Body:** `Nothing scheduled. Tests aren't open on your account yet.`
- **No button.** A "Schedule Now" button that 403s is worse than no button.

**Open:**
- **Body:** `Nothing scheduled. Pick a date and we'll remind you.`
- **Button:** `Schedule a test` → `/schedule`

### 5.4 My Tests, empty

Replaces `frontend/src/pages/index.jsx:361-366`.

- **Title:** `Nothing here yet`
- **Body:** `Finished tests land here — score, section chart, weak topics, and the worked solution for every question.`
- **Button (open):** `Take your first test` → `/schedule`
- **Button (locked):** none. Add the line `Tests aren't open on your account yet.` instead.

Also add a **filtered-empty** variant, which is reachable today with one test taken and a
different exam selected in the filter:
- **Title:** `No {EXAM} tests yet`
- **Body:** `You haven't taken a {EXAM} paper. Clear the filter to see everything.`
- **Button:** `Show all exams`

### 5.5 Forum, no posts

**There is no empty state at all today** — `frontend/src/pages/index.jsx:982-996` goes straight
from the spinner to `posts.map`, so zero posts renders a blank page under the filter row. With
an empty database this is the first thing a curious new user sees.

- **Title:** `No posts yet`
- **Body:** `The forum is new. If you're stuck on something, post it — a question with a specific topic in the title gets answered fastest.`
- **Button:** `Write the first post` (opens the existing New Post form)

Filtered variant (a filter chip is selected and that exam has no posts — far more likely than
the global case):
- **Title:** `Nothing here for {EXAM}`
- **Body:** `No posts for this exam yet. Ask the first question, or switch to All.`
- **Buttons:** `Ask a question` · `Show all`

### 5.6 Notifications, none

The existing state (`frontend/src/pages/index.jsx:1453-1454`) is fine in shape but bare, and is
in practice almost unreachable — every account gets a welcome notification at signup
(`backend/routes/auth.js:76`). Still worth writing, for the state after "mark all read" plus a
cleared list:

- **Title:** `Nothing new`
- **Body:** `Test results, scheduled-test reminders and badges show up here.`
- **No button.**

### 5.7 Strings to fix while you are in these files

| Where | Current | Replace with |
|---|---|---|
| `pages/index.jsx:245` | `AI generates a unique paper every time • Never repeats` | `Pick an exam and a difficulty. 15 questions, your exam's real marking.` |
| `pages/index.jsx:213` (403 = `test_mode` gate) | `No tests remaining. Please buy a plan to continue.` | `Mock tests aren't open on your account yet. We're switching them on in batches.` |
| `pages/index.jsx:213` (402 = out of credits — currently not handled separately) | — | `You've used all your test credits.` |
| `pages/Auth.jsx:201` signup incentive box | `🎁 Free: 5 mock tests • AI study notes • Forum access • 1 contest credit` | `Free to start: ask the Tutor anything, generate study notes on any topic, and join the forum. Mock tests are opening account by account.` — the 5 credits cannot be spent and the contest credit can never be spent at all. |
| `pages/index.jsx:1236` Monthly Pro features | `Leaderboard & rank comparison` | Delete the line. Nothing ranks users. |
| `pages/index.jsx:1261` Annual Pro features | `Contest entries (5 free)` | Delete the line. Contests cannot be played. |
| `pages/index.jsx:1275-1276` Elite features | `Unlimited contest entries`, `1-on-1 doubt support` | Delete both lines. Replace with `Worked solution for every question` and `Topic-level analysis on every paper`, which are true. |

---

## 6. Claims I want to make but cannot yet

Do not put any of these in the screens above. Each is one build away.

| Claim | The one thing that makes it true |
|---|---|
| "A paper written for you, never the same twice" | Put the user id (or the weak-topic list) into the cache key at `backend/utils/ai.js:147-151`. Note the cost consequence: it removes cache sharing and multiplies generation spend — `docs/unit-economics.md` is the input to that decision, not this document. |
| "Each test targets the topics you got wrong last time" | The same change. The weak topics are already computed (`exams.js:194-204`) and already passed to the generator (`:219`); a cache hit throws them away. |
| "Full-length papers — 90 questions for JEE, 180 for NEET" | Remove or raise the `TEST_MODE_QUESTIONS` override at `exams.js:109`, which is the line currently keeping the AI bill near zero. |
| "See where you stand against other aspirants" | A real ranking. Today `national_avg` / `better_than_percent` are averages over every attempt in the table, defaulting to 55/50 with no data (`exams.js:435-445`). Needs both a cohort and a defensible method. |
| "Weekly All-India contests, live leaderboard" | An endpoint that hands an enrolled candidate the contest paper and writes `score` / `rank` back to `contest_enrollments`. None exists. Until then the Contests nav item is a page that takes ₹11 and returns nothing. |
| "Questions in Hindi and English" | Flip `MULTI_LANGUAGE` to `true` in `frontend/src/config.js`. The generator and the on-demand translator both work (`utils/ai.js:263-297`, `exams.js:466-516`) — only the controls are hidden. This is the cheapest true claim on this list. |
| "5 mock tests for ₹9" | Live Razorpay keys. `/payments/create-order` returns 503 without them (`payments.js:218-221`). |
| "Practise previous years' questions" | A PYQ source. `StudyNote.type` already has a `'pyq'` value and nothing ever writes it. |
| "1-on-1 doubt support" | A human being. Currently promised on the Elite card. |
| "Solutions checked by experts" | A review pass over generated papers, and someone to do it. |
| "Join 10,000 aspirants" | Aspirants. Never write a user count until there is one, and then write the real one. |
| "Your progress, every day" (streak) | Streak only increments on a fresh login (`auth.js:151-156`), so a student using a 30-day refresh token never increases it. It is displayed in three places and is wrong in all three. |

---

## 7. Questions for the founder

These are product calls, not copy calls. I have not guessed at them.

1. **Should Screen 3 have a "request access" button?** Right now `test_mode` is flipped by hand
   in SQL, so the student has no way to ask. A one-line endpoint that records the request (or
   notifies you) would let Screen 3's CTA be `Put me on the list` instead of `Ask the Tutor`.
   Worth it, or is the batch-rollout line enough?
2. **Should Contests stay in the sidebar?** It is a nav item that takes ₹11 and cannot be played
   (`misc.js:103-155`). My recommendation is to hide the item until there is a contest endpoint;
   that is a bigger call than copy.
3. **How many accounts do you intend to switch on per week?** If the answer is "a handful, by
   hand", Screen 3 is right. If it is "everyone, next week", the honest move is to hold
   onboarding until `test_mode` is gone and ship it with the unlock.
4. **`MULTI_LANGUAGE` — on or off?** Hindi + English question papers is the strongest *true*
   differentiator available and it is one boolean away. It is off for a reason I do not know.
5. **Do you want the pre-signup box to keep mentioning 5 free tests?** It is technically true
   (the credits exist) and practically false (they cannot be spent). I have proposed removing the
   number; if you would rather keep it as an acquisition hook, say so and I will write a version
   that is still defensible.
