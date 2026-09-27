# ParikshaPro — Product Brief

**Date:** 2026-09-26 · **Author:** PM · **For:** Founder (solo dev)
**Question answered:** "Is startup ke liye kya add-on hona chahiye?"

Read before you act: the honest answer is that ParikshaPro does not have an add-on problem.
It has a **can't-take-money-safely, can't-survive-a-page-refresh, can't-be-found** problem.
Section 2 and the first three items of Section 3 are the whole answer. Everything below rank 5
is next quarter.

---

## 1. What exists today

Inventory from source. "Complete" = a real user can reach it and it does the whole job.

### Backend — only 4 route files exist

| Feature | Lives in | State |
|---|---|---|
| Register / login / refresh / logout | `backend/routes/auth.js` | Complete. Email+password only. |
| Email OTP verify + resend | `auth.js:89-128` | Complete, but see risk below. |
| Forgot / reset password | `auth.js:199-236` | Complete. |
| Google login | — | **Stub.** `users.google_id` column exists (`models/index.js:29`); no route, no UI, no SDK. Dead column. |
| Exam categories | `routes/exams.js:40` | Complete but **hardcoded** in `EXAM_CONFIGS`. The `exam_categories` table is seeded (`config/seed.js:14-30`) and then **never read**. Dead table. |
| Schedule exam (now / later) | `exams.js:54` | Works, **gated**: `if (!user.test_mode) 403`. Every paper forced to 15 questions (`TEST_MODE_QUESTIONS`) regardless of what the user picked. |
| Generate + start exam | `exams.js:129` | Works. AI-Based difficulty + weak-topic targeting are real (`exams.js:146-166`). **Charges a test on every call**, even when the paper already exists (`exams.js:202`). |
| Take exam (timer, palette, mark-for-review, anti-cheat) | `frontend/src/pages/ExamRoom.jsx` | UI complete and genuinely good. **State lives only in router state** — refresh, call, or crash = attempt lost, no resume, another test burned. |
| Submit + score | `exams.js:231` | Complete. Per-question topic/section captured into `answers` — this is the most valuable data you own and nothing reads it yet. |
| Results + section charts + review | `exams.js:314`, `pages/index.jsx:343` | Complete. `national_avg` / `better_than_percent` computed live from all attempts — meaningless below ~50 attempts per exam. |
| AI performance analysis | `exams.js:396` | Complete, on-demand (user clicks). Includes `predicted_rank` — currently an LLM guess, not a calculation. |
| Hindi translation of a finished paper | `exams.js:355` + `utils/ai.js:263` | **Built, working, switched off.** `frontend/src/config.js` → `MULTI_LANGUAGE = false` hides every control. |
| Question cache | `utils/ai.js:44-71`, model `QuestionCache` | Complete. 6h TTL for papers, 24h for notes. Key excludes user and weak topics, so **two users with the same exam+difficulty+size get the identical paper** — while `/schedule` advertises "AI generates a unique paper every time • Never repeats" (`pages/index.jsx:198`). |
| Plans, orders, verify, invoice, history | `routes/payments.js` | Built end-to-end incl. Razorpay invoice creation. **Two ways to get a paid plan for free** — see 2.1. |
| Razorpay webhook | `payments.js:255` | **Broken.** `express.raw()` is mounted for that path (`server.js:69`), so `req.body` is a Buffer; `req.body.event` is always `undefined` and the HMAC is computed over `JSON.stringify(<Buffer>)`. No webhook has ever matched. |
| Contests | `routes/misc.js:103-155`, `pages/index.jsx:553` | **Half-built and it takes money.** You can list, pay ₹11, enroll. There is **no endpoint to generate or take a contest paper**: `contests.generated_exam_id` is never set, `contest_enrollments.attempt_id` / `score` / `rank` are never written, `results_published` is never used. Leaderboard therefore always empty. Cron flips statuses to `completed` with zero results. Five contests are seeded live (`seed.js:52-58`). |
| Forum: posts, replies, votes, helper badge | `misc.js:160-252` | Complete. Reply notification works. |
| Study notes | `misc.js:259-301` | **Half-built.** `/study/ai-note` saves with `is_public: false`; `/study/notes` filters `is_public: true`. The public library is therefore permanently empty, and `pages/index.jsx:687` fetches `savedNotes` and **never renders it**. Every note view is a fresh AI call unless the 24h cache hits. `StudyNote.type` enum already has `'pyq'` — nothing writes it. |
| AI tutor chat | `misc.js:308`, `pages/index.jsx:894` | Works. **No persistence** — refresh loses the conversation, no model, no table. No per-user cap beyond 5 req/min. |
| Referrals | `auth.js:52-60,99-107` | Complete: referee +2 tests, referrer +1 on verify. |
| Badges | `exams.js:437`, `misc.js:182` | Partial. `topper`, `consistent`, `perfectionist`, `helper` awarded. `ambassador` shown in the UI but **never awarded**; `speedster` in the DB enum and nowhere else. |
| Streak | `auth.js:146-154` | **Effectively broken.** Only updated inside `/login`. A user who stays signed in (30-day refresh token) never increments it. It is displayed in three places. |
| Notifications + cron reminders | `misc.js:63-82`, `server.js:185-215` | Complete (in-app + email). No push. |
| Admin: users, transactions, analytics, contests, broadcast, forum mod | `misc.js:328-455`, `pages/admin/index.jsx` | Built — **except `/admin/stats` throws.** `Transaction` is used at `misc.js:338` but is not in the import list at `misc.js:5-8`. `ReferenceError` → 500 → the admin Overview tab never loads. |

### Frontend — 12 routes, all behind login

`App.jsx`: `/dashboard`, `/schedule`, `/my-tests`, `/results/:id`, `/exam`, `/contests`, `/study`,
`/forum`, `/ai-tutor`, `/profile`, `/billing`, `/notifications`, `/admin/*`.
`/` and `*` both redirect to `/dashboard` → which bounces to `/login`.

**There is no public page. None.** No landing page, no pricing page, no exam page, no sample
test, no blog. With zero marketing budget, the entire acquisition surface is a login form.

Other frontend specifics:
- `ScheduleExam` reads `exam.sections_config` (`pages/index.jsx:147`) but `/exams/categories`
  returns `sections`. So "Full Paper" always says **75Q** for every exam. Same endpoint omits
  `icon` and `color`, so the exam picker cards render a blank icon and `border: 2px solid undefined`.
- Android app exists (`frontend/capacitor.config.json`, Capacitor WebView, origins allow-listed
  in `server.js:30-31`). It is the web build in a shell — no offline, no push, no native storage.
- Billing page advertises features that do not exist: "1-on-1 doubt support", "Contest entries
  (5 free)", "Leaderboard & rank comparison" (`pages/index.jsx:1128,1153,1168`).

---

## 2. Gaps that block launch

Ranked. Nothing below #1 matters if #1 is live.

### 2.1 Anyone logged in can activate any paid plan for free — BLOCKER
Two independent holes in `routes/payments.js`:

```js
// /verify, line 210 — mock_payment comes from the CLIENT body
if (!mock_payment && process.env.RAZORPAY_KEY_SECRET && ...) { /* signature check */ }

// /mock-complete, line 277 — no environment gate at all
router.post('/mock-complete', auth, async (req, res) => { ... activatePlan(...) })
```
`POST /payments/create-order {plan_id:'elite'}` → `POST /payments/mock-complete {transaction_id}`
→ elite, 9999 tests, ₹0. Works with live Razorpay keys.
**Why it blocks:** the day one person tweets this, revenue is zero and 9999 AI tests per account
are yours to pay for.
**Smallest fix (S, ~2h):** gate both paths on a single server-side `const MOCK = !getRazorpay()`
and ignore `req.body.mock_payment` entirely. Then flip to live Razorpay keys.

### 2.2 A refresh mid-exam destroys the attempt and burns a paid test — BLOCKER
`ExamRoom` keeps `examData` and `answers` only in `useLocation().state`. Nothing is on the
server until submit. And `/exams/:id/start` decrements `tests_remaining` and creates a fresh
`ExamAttempt` on **every** call (`exams.js:202-216`), so restarting costs another test.
On a ₹8,000 Android phone on 4G, a WhatsApp call during a 60-minute test kills the attempt.
**Why it blocks:** this is the single most-refunded, most-1-star-reviewed failure mode in Indian
test-prep apps.
**Smallest version (M, ~2 days):** `PATCH /exams/attempts/:id/progress` saving the answers JSON
every 20s + on visibilitychange; `GET /exams/attempts/:id/resume` returning `exam_data` + saved
answers + elapsed time; `/start` returns the existing in-progress attempt instead of creating a
new one and charging again.

### 2.3 Contests take ₹11 and deliver nothing — BLOCKER (also a refund/consumer-law risk)
No contest paper, no contest attempt route, no scoring, no rank, no prize fulfilment.
**Smallest version (S, ~3h):** hide the Contests nav item and set seeded contests to
`cancelled`. Ship contests when there are 200+ active users to fill a leaderboard — not before.
Building it properly is L and competes with nothing you need this month.

### 2.4 Registration hard-fails if Gmail SMTP hiccups
`auth.js:63-69` deletes the user and returns 500 if either welcome or OTP mail fails. Gmail SMTP
is ~500 mails/day and lands OTPs in spam.
**Smallest fix (S, ~3h):** create the user, send mail async, let them verify later; move to a
transactional provider (Resend/Brevo free tier) with a proper from-domain.

### 2.5 No public page, so no one can arrive
**Smallest version (M, 2 days):** one static landing route + one per-exam page
(`/exam/ssc-cgl`) with a **free 10-question sample test that needs no signup**, rendered from
the question cache. This is also your only zero-budget SEO asset.

### 2.6 Admin Overview 500s (`misc.js:338`)
**Fix: S, 5 minutes.** Add `Transaction` to the import at `misc.js:5`.

### 2.7 Exam generation is still allow-listed to `test_mode` accounts
A paying user cannot generate an exam. Whatever else ships, this flag must come off for at
least one exam category, with a per-user daily cap replacing it (see 3.2).

---

## 3. Add-ons, ranked by impact ÷ effort

Cost note used throughout: ~370-600 output tokens/question, `AI_CHUNK_SIZE=15`, so **one chunk
= one request**. A 15Q mini-paper = ~3 requests. A full JEE paper (90Q) = 6. NEET (180Q) = 12.
NDA (270Q) = 18. At ~1500 Gemini requests/day that is **~500 mini-papers or ~80-250 full papers
per day, total, across all users** — before notes, translation and tutor chat take their share.
Any add-on that adds an LLM call per user per day is a ceiling you will hit at 300 users.

---

### 1. Practice Mode — reuse the questions you already paid for (**highest ranked**)
**One line:** A free, untimed question bank built entirely from questions already generated,
filterable by exam → subject → topic.
**For:** every free user, and every paid user between mocks. The job: "I have 20 minutes in a
bus, let me do 10 Quant questions" — which a 60-minute mock cannot serve.
**Effort:** M (3-4 days). Needs a `questions` table (flatten from `generated_exams.exam_data` on
write), a topic index, and one page.
**Cost risk:** **zero marginal AI cost.** This is the point. Serving is a DB read. It converts
sunk generation spend into unlimited engagement and lets you give free users something real
without touching the 1500/day ceiling.
**Why now:** it is the only feature on this list that *lowers* cost per active user, and it is
the foundation for #3, #4 and the free sample test in 2.5. Without it, every minute of
engagement costs you tokens — which is not a business.

### 2. Daily practice drill + a streak that actually works
**One line:** 5 questions a day from Practice Mode, pushed at a fixed hour, feeding a streak
that increments on *activity* rather than on login.
**For:** the free user in months 1-3 of a year-long prep cycle. Job: build the habit that makes
them buy in month 4.
**Effort:** S (1 day) once #1 exists. Reuse `Notification` + the existing cron.
**Cost risk:** zero AI. Email volume only — keep it in-app + email until FCM is wired.
**Why now:** retention is the metric that decides whether a ₹49 plan ever gets bought, and this
is the cheapest retention mechanic you can build. Also fixes the streak bug (`auth.js:146`),
which currently lies to users on three screens.

### 3. Weakness drill — "10 questions on your 3 weakest topics"
**One line:** Turn the per-question `topic`/`isCorrect` data already stored in
`exam_attempts.answers` into a targeted retry set, with wrong answers resurfacing on day 3 and
day 10.
**For:** users with 2+ completed mocks — i.e. the people closest to paying.
**Effort:** M (2-3 days) on top of #1. Pure SQL + a schedule table; no new AI.
**Cost risk:** zero if it draws from the bank; only generate fresh questions when the bank has
<20 for a topic, and cap that at 1 generation/user/day.
**Why now:** this is the actual differentiation. Testbook has 50,000 questions; it does not know
that *you* keep failing Time & Work. You already collect the data and throw it away.

### 4. Turn Hindi back on for review + notes (not for generation)
**One line:** Flip `MULTI_LANGUAGE` for the review toggle and study notes only, keeping
generation English-only and translating on demand.
**For:** SSC / RRB / IBPS Hindi-medium aspirants — the largest, least-served, most
price-sensitive segment, and the one where Testbook's Hindi is weakest.
**Effort:** S (1 day). The endpoint, the helper and the UI all exist and are tested
(`exams.js:355`, `ai.js:263`, `config.js:8`).
**Cost risk:** one-off ~1 request per 15 questions **per paper, ever** (stored back onto the
paper). A 15Q paper costs 1 extra request only if someone asks for Hindi. Bounded.
**Why now:** you already paid for it; it is switched off. Highest ratio on the list by raw
effort. Caveat: someone who reads Hindi must spot-check 2 papers before launch — machine Hindi
that reads wrong is worse than English.

### 5. Exam calendar + notification dates
**One line:** A per-exam page of notification date, application window, exam date, with a
"remind me" toggle.
**For:** every aspirant. Job: "when does the SSC CGL 2027 form open?" — a question people
Google weekly and that competitors monetise with app installs.
**Effort:** S (1 day) for 2 exams. A JSON file + one page. Do **not** build an admin CMS for it.
**Cost risk:** zero AI. Cost is your attention: dates change and a wrong date is a trust
disaster. Two exams only.
**Why now:** it is your best organic-search surface (2.5) and the strongest reason to allow
notifications. Later if you can't commit to checking the dates monthly — then don't ship it.

### 6. Real percentile + rank band (replace the LLM's guess)
**One line:** Compute percentile from actual attempts for that exam+config, and show a rank band
only when n ≥ 50; otherwise say "not enough data yet".
**For:** paid users. Job: "am I in the top 10%?" — the single most-asked question in Indian test
prep, and the reason people buy mock packs at all.
**Effort:** S (1 day). `exams.js:324-334` already computes the raw numbers; it just needs an
honesty gate and a proper label. Drop `predicted_rank` from the AI analysis prompt — an LLM
inventing "AIR 12,000-15,000" from a 15-question test is the kind of thing that ends trust.
**Cost risk:** zero AI, and it *removes* tokens from the analyze prompt.
**Why now:** cheap, and it stops the product from lying. Its real value arrives with volume, so
build the gate now and it turns on by itself.

### 7. Previous-year papers (PYQ) — one exam, manually imported
**One line:** 3 real SSC CGL past papers, typed/imported as fixed papers, taken through the same
ExamRoom.
**For:** serious aspirants. PYQs are the single most-trusted asset in this market; "AI-generated"
still carries suspicion.
**Effort:** M-L (4-6 days), and most of it is **data entry, not code** — the schema
(`study_notes.type = 'pyq'`, `generated_exams`) is already there.
**Cost risk:** zero AI forever. Highest-value-per-token content you can own.
**Why now:** it is the one thing that makes a skeptic install. But it is also the item most
likely to eat two weeks, so: **one exam, three papers, hand-checked.** Do not use an LLM to
"recall" past papers — it will hallucinate questions and attribute them to a real exam, which is
both wrong and a credibility bomb.

### 8. Tutor chat persistence + a hard per-user cap
**One line:** Store tutor conversations; cap at 20 messages/day for paid, 5 for free.
**For:** existing users; mostly a cost-control measure dressed as a feature.
**Effort:** S (1 day).
**Cost risk:** this *reduces* risk. "Elite: AI tutor (unlimited sessions)" is currently an
unbounded promise on a 1500/day free tier — at ~600 tokens/reply one enthusiastic elite user can
consume a meaningful share of a day's budget.
**Why now:** do it the same week you turn off `test_mode`, not before.

---

### Considered and rejected

- **Peer/live test rooms** — needs sockets, a third always-on service (Northflank Sandbox gives
  you 2), and enough concurrent users to fill a room. You have neither. Rejected on infra.
- **Human doubt-solving / "1-on-1 doubt support"** — it is sold on the Elite card today and does
  not exist. A solo founder cannot staff it. **Remove the claim from the pricing page this week.**
- **Video lectures / current-affairs daily digest for UPSC** — both are daily editorial
  commitments. A daily current-affairs feed also means a scheduled LLM call forever, and UPSC
  aspirants will catch factual errors faster than anyone. Rejected: wrong cost shape for one person.
- **Full offline mode** — real offline needs conflict resolution on submit. The 80% version is
  already covered by autosave (2.2). Rejected as redundant this quarter.
- **Coaching-institute / teacher accounts (B2B)** — genuinely the best revenue idea here (one
  institute = 200 seats, no CAC). But it needs bulk accounts, roles, cohort reports and invoicing:
  L+, and it is unsellable until the student product is stable. **Deferred, not rejected** —
  revisit at 500 active students.
- **Generating every paper bilingually** — doubles output tokens on every generation
  (`ai.js:162`) and halves your daily paper ceiling. #4 gets 90% of the value for ~5% of the cost.
- **All 11 exams at launch** — 11 exams × difficulty × size fragments the cache so badly that
  almost nothing is ever reused. **Launch with 2** (SSC CGL + RRB NTPC: year-round demand, Hindi-
  medium, price-sensitive, highest cache reuse because everyone takes the same paper). Add
  JEE/NEET in December, ahead of the Jan-May season.
- **Prize-money contests** — real-money prizes in India drag in gaming/lottery regulation, GST
  and payout plumbing. Not for a pre-revenue solo founder.

---

## 4. What NOT to build

1. **Do not build contests properly.** Right now it is a paid dead end (2.3) — switch it off
   this week. A leaderboard with 4 people is worse than no leaderboard, and the paper generation
   for a synchronised all-India contest is exactly the spend pattern your free tier cannot absorb.
2. **Do not build a push-notification stack, in-app chat, or a social feed.** You have 0 users.
   Notification infrastructure for nobody is the purest form of wasted week.
3. **Do not add exam #12.** Every new exam multiplies the config space, dilutes the question
   cache, and adds a syllabus you must keep correct. Subtract instead: two exams until one of
   them has 100 weekly active users.
4. **Do not build a "study plan generator", "AI career counsellor", or any new
   prompt-plus-a-page feature.** You already have three (notes, tutor, analysis) and two of them
   are half-wired: the notes library can never show a note (`is_public: false` vs the
   `is_public: true` filter) and `savedNotes` is fetched and never rendered. Fixing those two is
   an afternoon and worth more than a fourth AI surface.
5. **Do not build an admin CMS for anything.** Exam calendar, PYQs, featured notes — a JSON file
   in the repo and a redeploy is correct at this size. You are the only admin.
6. **Do not raise prices or add a plan tier.** Five tiers (₹9/49/59/299/499) for zero customers
   is a pricing page nobody can parse. Ship two: **Free** and **₹99/month**. The ₹9 and ₹59 tiers
   exist only to confuse; ₹499 "unlimited" is an uncapped liability against a free AI tier.

---

## 5. The next 30 days

One developer. Assume ~4 focused hours/day → roughly 20 working hours/week.
Ordered so that each week is shippable on its own.

### Week 1 — "Stop the bleeding" (nothing new, everything safe)
- Close both free-plan holes in `payments.js` (2.1); switch Razorpay to **live** keys and make
  one real ₹9 payment end-to-end from a phone.
- Add `Transaction` to the `misc.js` import (2.6). 5 minutes.
- Disable Contests: hide the nav item, set seeded contests to `cancelled` (2.3).
- Delete the false claims from the Billing page: "1-on-1 doubt support", "Contest entries",
  "Leaderboard & rank comparison". Collapse to **Free + ₹99/month (25 tests)**.
- Make registration survive an SMTP failure (2.4) and move mail off Gmail SMTP.
- Fix the `sections_config` / icon / colour mismatch on `/exams/categories`.
**Ships:** an app that can take real money and does not promise things it lacks.
**Success:** 1 real payment received; 0 plans activatable without payment.

### Week 2 — "Survive the exam" (the retention blocker)
- Answer autosave + resume for in-progress attempts (2.2).
- `/exams/:id/start` returns the existing in-progress attempt instead of charging again.
- Remove the `test_mode` gate for **SSC CGL and RRB NTPC only**; replace with a per-user daily
  generation cap (free: 1/day, paid: 5/day) and a global daily counter that fails gracefully
  ("aaj ka quota poora — kal subah try karo") instead of a 500.
- Raise the mini-paper cap from 15 to 25 questions for paid users only.
**Ships:** a paying user can generate and complete a real SSC mock without losing it.
**Success:** 10 mocks completed end-to-end by 10 people who are not you; 0 attempts lost to
refresh; daily Gemini requests stay under 600.

### Week 3 — "Make the tokens work twice"
- Practice Mode (#1): flatten generated questions into a `questions` table on write, build the
  topic-filtered practice page.
- Fix Study Notes: save AI notes as public, render the saved-notes list.
- Turn `MULTI_LANGUAGE` back on for review + notes (#4), with one Hindi reader spot-checking two
  papers before it goes live.
**Ships:** unlimited free practice at zero marginal AI cost, in Hindi and English.
**Success:** ≥40% of week-2 users return in week 3 and do at least one practice set; marginal AI
cost per active user trends down, not up.

### Week 4 — "Be findable, be habit-forming"
- Public landing page + `/exam/ssc-cgl` page with a **no-signup 10-question sample** served from
  the question bank (2.5). Sitemap, meta tags, one honest H1.
- Daily drill + activity-based streak (#2), with the streak bug fixed.
- Real percentile with the n ≥ 50 gate; remove `predicted_rank` from the analyze prompt (#6).
- Weakness drill (#3) if the week holds; if it does not, it is the first item of week 5.
**Ships:** something a stranger can find, try, and come back to tomorrow.
**Success by day 30:** 100 signups from non-paid channels · 30 users completing ≥2 mocks ·
**5 paying users at ₹99** · AI spend under ₹500 for the month · zero payment incidents.

**The number that decides everything:** if 30 days of this produces fewer than 5 paying users,
the problem is distribution or the exam choice — not the feature list, and the answer is still
not to build more features.

---

### Where there is no data (stated honestly)

You are pre-launch, so **every ranking above is a judgement, not a finding.** Specifically:
- "Practice Mode drives retention" is a guess. Test it by shipping it to the first 50 users and
  measuring D7 return rate against the week-2 cohort that did not have it.
- "SSC + RRB before JEE/NEET" is a guess based on year-round demand and Hindi-medium fit. Test
  it in week 4 by publishing both exam landing pages and comparing organic clicks over 14 days.
- "₹99 is the right price" is a guess. Test it by charging it — not by asking people whether
  they would pay.
The cheapest way to get all three answers is the 30-day plan above, which is why it is the plan.
