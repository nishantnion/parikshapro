# What to build next

**Date:** 2026-10-01 · **Author:** PM · **Read from source on** `feat/mobile-shell`
**Companion docs:** `docs/app-scope-mobile.md` (what is in the app), `docs/unit-economics.md`
(the binding constraint), `docs/growth-plan.md` (channels and pricing), `docs/contest-design.md`
and `docs/olympiad-design.md` (specced, deliberately deferred).

Everything below is checked against code. Where a claim is a judgement or an assumption,
it says **guess**. There is still **no usage data** — nobody has taken a test in anger — so
this is ranked by argument, and §5 lists the queries that would overrule me.

---

## 0. The one-paragraph version

The product is in an unusual and dangerous state: the app got good this week, and it is still
true that **a stranger who signs up cannot take a test**. `backend/routes/exams.js:91` and
`:169` reject generation for anyone without `users.test_mode = 1`, and nothing in the admin API
can set that flag (`backend/routes/misc.js:438` accepts `plan_type, tests_remaining, role,
is_verified` and nothing else) — so every new account needs the founder to run SQL by hand.
The correct next move is not a feature. It is **ten real students, one complete test each, this
week**, and the only building allowed is what those ten need. That is about **2.5 dev days**,
not two weeks. Everything else in this document — contests, billing, public pages, the question
bank — is correctly ordered *after* the first evidence that a student will finish a paper and
come back for a second.

---

## 1. The single most important thing

> ### Get ten real students through a complete test, on a build they can install, this week.
> Then read §5's queries and let them pick what comes next.

**The user problem in one sentence:** a new account can sign up, see a polished home screen,
tap "create test", and be told "Test generation is not enabled for this account yet"
(`frontend/src/pages/Generating.jsx:84`).

**Who exactly it is for:** ten students the founder can reach personally — a WhatsApp group of
SSC/IBPS aspirants, or one coaching class — not strangers from the internet. Warm users need no
landing page, tolerate a sideload, and will answer the phone when something breaks. That is why
this is reachable this week and acquisition is not.

### What it actually takes

| | Work | Effort |
|---|---|---|
| a | **One migration window against production**, then merge PR #8 | 0.5 d |
| b | **A build they can install without you** | 0.5 d |
| c | **Two guards so ten people at once do not cost money or trap a student** | 0.5 d |
| d | **Watch them by SQL** (§5), fix only what blocks a test | 1 d, reactive |

**(a) The migration.** Three schema changes should land in one deliberate window, because
production runs `DB_SYNC=none` and a second window is a second risk:

1. `notifications.type` — add `'exam_ready'` and `'test_unfinished'`. The model already declares
   them (`backend/models/index.js:206`). The production enum does not. On a strict-mode TiDB the
   insert in `backend/utils/notifyJobs.js:75` and `:172` throws, is swallowed by the surrounding
   `try/catch`, and **the paper-ready push and the unfinished-test nudge you shipped today do
   nothing in production.** This is the cheapest high-value line in the whole document.
2. `usage_counters` — the table PR #8 needs.
3. `users.onboarded_at DATETIME NULL` — onboarding completion is localStorage-only today and
   `frontend/src/pages/Welcome.jsx:22-31` says so in a comment, which asks for exactly this
   column and asks for it in this migration. Signing in on a second device replays onboarding.

Then merge PR #8. It is written and reviewed; the only reason it is sitting there is this
migration. It removes the per-signup SQL chore permanently, which is what makes "invite ten more"
cost nothing.

**(b) Distribution — and this is the part that is under-appreciated.** The only artifact today is
a **debug APK attached to a GitHub Actions run** (`.github/workflows/android.yml:63-67`, 30-day
retention), downloadable only by someone with repo access. There is no Play listing, no signed
release, no stable link. Two options, and I have a strong preference:

- **Preferred: serve the mobile shell on the mobile web.** `frontend/src/routes.jsx:11,26` picks
  `MobileShell` only when `Capacitor.isNativePlatform()` is true — and the dev override is
  stripped by `import.meta.env.PROD` (`:18`). So **parikshapro on a phone browser today shows the
  old sidebar drawer** (`frontend/src/shell/AppLayout.jsx`), i.e. none of this week's work.
  `MobileShell.jsx` imports no Capacitor API — it is pure React — so choosing it on
  `matchMedia('(max-width: 768px)')` as well as on native is roughly ten lines. What it buys:
  a link you can paste into WhatsApp, zero sideloading, zero "install from unknown sources"
  dialog, and every later fix reaching all ten users in the time Vercel takes to deploy.
  The things that are native-only — push, screenshot block, hardware back — degrade to absent,
  not broken, and `frontend/src/utils/native.js` already guards for that.
- **Fallback: cut a GitHub Release with the APK** so there is a permanent link. Still a sideload,
  still a scary Android dialog, still a manual re-send on every fix.

**(c) Two guards.** Ten invitations sent to one WhatsApp group at 8 p.m. means several
simultaneous generations. `AI_MAX_PARALLEL` defaults to 5 (`backend/utils/ai.js:13`), so one
paper is five concurrent Gemini calls; `docs/unit-economics.md` §3.2 puts the free-tier break at
**2-3 concurrent users**, and `callAI` (`ai.js:115-121`) catches *any* Gemini error and silently
spends Claude instead. Set `AI_MAX_PARALLEL=2` and add the daily Claude spend counter
(unit-economics lever 5, ~20 lines). Second guard: the submit trap in item 3 below.

**(d) Watch them.** No analytics stack, and you do not need one for ten people. Run the §5
queries each evening.

### Why not the obvious alternatives

- **"Finish contests first."** They are the most visible broken thing — `misc.js:169-221` has
  four read-only endpoints and no endpoint that serves a contest paper or writes a score, while
  `payments.js:170-176` happily takes ₹11. But `docs/contest-design.md` is five new endpoints,
  new tables, a cron family and a fairness model: multiple weeks. Building a competitive
  leaderboard for an audience of zero is the definition of building for nobody. **Stop charging
  (item 4), do not build.**
- **"Ship public pages and start acquisition."** Real and necessary (item 7), but it serves
  strangers, and you should not send strangers to a funnel you have never seen a human complete.
  Its other justification — Razorpay live keys — only matters once someone wants to pay.
- **"Turn on billing."** `payments.js:193` returns 503 without live keys. Nothing is learned
  from a purchase flow until a student has taken a test and wanted a sixth one.
- **"Build the question bank"** (`growth-plan.md` move 1, `olympiad-design.md` §5.1). It is the
  right architecture and I still believe that. It is also an optimisation of a cost you are not
  paying: ten users × 5 free tests = 50 papers of 15 questions, which is ₹0 on the free tier and
  about 150 Gemini requests total. Build it when volume or a repetition complaint says to.
- **"Turn on Hindi."** One boolean, and the single best differentiator for this market. It is
  also the only true per-user AI cost in the system — ₹2.67 per 15Q paper, 2× the cost of
  generating it (`unit-economics.md` §1.5) — and it is very hard to walk back once students have
  seen it. It goes behind the translation cache (lever 1), not before it.

**Success metric for the whole exercise, and it is deliberately small:** **8 of 10 invited
students submit at least one test within 72 hours, and 4 of them start a second one within 7
days.** Those are guesses at the right bar, not benchmarks. If activation is below half, nothing
on the list below matters and the next job is finding out why — most likely by phoning them.

**Cost:** ~2.5 dev days, ₹0 of AI at this volume, ₹0 of infra.

---

## 2. Ranked, after that

| # | Item | Effort | Unblocks |
|---|---|---|---|
| 1 | Migration window + merge PR #8 | 0.5 d | Everything. Prereq for 2-8 |
| 2 | Mobile shell on the mobile web | 0.5 d | Distribution without a Play listing |
| 3 | Stop trapping a student when submit fails | 0.5 d | The only data-loss path a user can see |
| 4 | Stop taking money for contests | 1 h | Refund/complaint risk; Play policy risk |
| 5 | Six numbers in the admin Overview | 0.5 d | Every ranking decision after this one |
| 6 | Claude spend guard + `AI_MAX_PARALLEL=2` | 0.5 d | Caps the one unbounded bill |
| 7 | Public pages: landing, `/terms`, `/privacy`, `/refund`, `/contact`, robots, sitemap | 2 d | Prereq for 8, for Play, for any acquisition |
| 8 | Razorpay live + end-to-end purchase | 1 d + KYC wait | The first rupee |

**1. Migration window + PR #8.** Covered above. It is first because three separate pieces of
shipped work are inert without it, and because a `DB_SYNC=none` production deserves one careful
window rather than three casual ones.

**2. Mobile shell on the mobile web.** Covered above. ~10 lines in `routes.jsx`. Known
side-effect: an admin opening `/admin/*` on a phone would get the tab bar — an audience of one
with a laptop, acceptable. **Guess:** this converts more of the ten than a sideload does, because
an APK from a Drive link asks a student to override an Android security warning from someone they
barely know.

**3. Stop trapping a student when submit fails.** `frontend/src/pages/ExamRoom.jsx:187-203`: on a
network failure at submit, the student gets `toast.error('Submission failed: ...')` and stays on
an exam screen that, by design, has no exit. Their answers are safe in localStorage
(`:13-14`); nothing tells them that. The full offline submit queue specced in
`app-scope-mobile.md` §3.1 is ~1 day and **is not yet built** — but the cheap half is: keep the
local store, replace the toast with "Your answers are saved on this phone", and offer **Retry**
and **Exit to Home**. Half a day, no schema change, no new endpoint. Do the full queue only if
§5 query 2 shows stuck attempts.

**4. Stop taking money for contests.** `payments.js:170-176` creates a real order of type
`contest_enrollment`; `models/index.js:120-121` declares `rank` and `score` that nothing writes;
`backend/config/seed.js:53-57` seeds five contests at ₹11 that may exist in production. The APK
already excludes the route (`routes.jsx:140`) but the **website does not**. One hour: reject
`contest_enrollment` orders at the API, hide the enroll button, leave `contest-design.md` on the
shelf. If §5 query 6 returns any successful contest transaction, this jumps to the top of the
list and becomes a refund, not a backlog item.

**5. Six numbers in the admin Overview.** You have a database and no way to look at it without a
SQL client. Put the §5 queries behind the existing `adminRouter` and render them on the Overview
tab. Half a day, and it is the difference between ranking by argument (this document) and
ranking by evidence (the next one). One line of related hygiene: the hourly purge at
`server.js:267-268` **deletes** expired `question_cache` rows, which destroys `hit_count`
(`models/index.js:225`) — the cache multiplier that `unit-economics.md` §6 calls "the one
number" is therefore unmeasurable historically. Zero the payload instead of deleting the row.

**6. Claude spend guard.** `ai.js:115-121` falls back to Claude on *any* Gemini error, including
a rate limit, with no counter and no alert; `unit-economics.md` §3.1 #5 puts the $5 prepaid
balance at ~176 papers, i.e. under three days of a Gemini outage. ~20 lines for a daily counter
that fails loudly. Not a saving — a cap on a downside that currently has none.

**7. Public pages.** There is no landing page, no policy page, no `robots.txt`, no `sitemap.xml`
— `routes.jsx:150` sends `/` straight to `/dashboard`, so a stranger's first experience of the
product is a login form with no explanation. Razorpay will not issue live keys without Terms,
Privacy, Cancellation & Refunds, Contact and Pricing pages (`growth-plan.md` §6), Play wants a
privacy policy URL, and SEO (`growth-plan.md` channel 3) cannot start without them. Note the
honest constraint: a React SPA route does not index reliably — these four or five need
prerendering or plain HTML. **Why not sooner:** none of it helps the ten warm users.

**8. Razorpay live.** Prereq: item 7, plus KYC. The code is in better shape than the docs
suggest — the webhook signature now hashes the raw buffer and fails closed without a secret
(`payments.js:318-341`), and `/mock-complete` is behind an explicit `ALLOW_MOCK_PAYMENTS` opt-in
(`:24`). What is missing is configuration and a real end-to-end test. Do not let this start
before a student has asked to pay.

---

## 3. What to explicitly NOT build — and what deferring costs

This is the section that saves you weeks.

| Don't build | Cost of deferring |
|---|---|
| **The contest system** (`contest-design.md`). Weeks of endpoints, tables, crons, fairness. | You lose a claim, not a feature — it has never worked. `growth-plan.md` §5 is right that a free daily ranked mock is the strongest retention loop available, so this comes back *after* ten users retain. |
| **Olympiads** (`olympiad-design.md`). 44 exam configurations. | The founder's stated wish waits for the question bank, which it depends on anyway. Deferring costs nothing this quarter. |
| **The question bank.** The right architecture, wrong week. | You keep paying ~₹1.35 per uncached 15Q paper and every user in a 6-hour window gets a byte-identical paper (`ai.js:147-151`). At 50 papers/week that is rupees. It becomes urgent the day someone says "I got the same paper twice" or papers/day passes ~100. |
| **Hindi** (`MULTI_LANGUAGE` in `frontend/src/config.js`). | The best differentiator stays off for one cycle. Shipping it first costs ₹2.67/paper/user forever and makes the ₹49 plan loss-making (`unit-economics.md` §4.2). |
| **Full-length papers** (lifting `TEST_MODE_QUESTIONS`, `exams.js:12`). | Your "IBPS Clerk mock" is 15 questions, not 100 — a real credibility cost with a serious aspirant, and `growth-plan.md` §6 flags it. But lifting it is a 6×-18× AI cost increase with no cache plan. Mitigate with honest labelling ("15-minute speed drill"), not with generation. |
| **Any new AI-calling surface** — camera doubt-scan, voice, extra tutor entry points. | Camera-to-tutor is the most valuable *eventual* mobile feature and it is still a no: multimodal calls can never be cached, there is no upload endpoint or object storage anywhere in this repo, and OCR on a cheap camera is the product rather than a feature of it. |
| **The forum.** Full CRUD exists; zero posts. | An empty community reads as a dead product. Keep it reachable, do not promote it, do not improve it until there are ~50 posts. |
| **Badges, streak rings, gamification.** `streak` increments on login (`auth.js:146-156`), so with a 30-day refresh token it is simply wrong, and `UserBadge` has no award logic. | Deferring costs nothing. Moving the streak increment to attempt submission is a small, correct fix — bundle it into item 5's PR, do not build a feature on top of it. |
| **Rewriting `ExamRoom`'s state logic.** | Its comments document five already-fixed bugs in the one screen where a bug costs a student a paid attempt. Restyle only. |
| **A tablet or landscape layout, a light theme audit, PDF export, in-app support chat.** | Nothing. These are zero-evidence features. |

One more, aimed at the specific temptation of this week: **do not add a fifth tab, a second
home-screen module, or a new sheet to an app nobody has used.** The redesign's value is that it
is small. Every screen added before the first ten users is a screen added on a guess.

---

## 4. Decisions only you can make

1. **Migration window.** Do you run `notifications.type` + `usage_counters` + `users.onboarded_at`
   as one manual `ALTER` session against production this week, or do you want a checked-in
   migration script first? *(Options: one manual window now / script first, ~0.5 d later.)*
2. **Distribution for the first ten.** Mobile shell on the web (recommended), signed APK via a
   GitHub Release, or both? *(This decides whether item 2 happens at all.)*
3. **Who are the ten?** Name them. Coaching class, WhatsApp group, college friends, or your own
   Telegram contacts — the channel changes nothing technically and changes everything about what
   you learn. *(If the answer is "I don't have ten", that is the real blocker and it is a
   growth-plan §4 problem, not an engineering one.)*
4. **Which exam do the ten sit?** `growth-plan.md` §0.2 argues IBPS/SSC over JEE/NEET, and the
   IBPS Clerk Prelims calendar peaks right now. Do we point all ten at one exam — which makes the
   cache warm, the paper comparable, and feedback legible — or let them pick? *(Options: all SSC
   CGL / all IBPS Clerk / free choice.)*
5. **Contests: disable or refund?** If any ₹11 enrollment succeeded in production, the answer is
   refund-then-disable. *(Query 6 answers the "if".)*
6. **Vercel.** `unit-economics.md` §3 #2: Hobby is non-commercial and binds at the first paying
   user, not at a revenue threshold. Do we plan to move to one Hetzner box with
   `SERVE_FRONTEND=true` (~₹450/mo) before billing goes live, or pay for Vercel Pro (~₹1,920/mo)?
   *(Does not block this week. Blocks item 8.)*

---

## 5. What we would know if we looked

There is no analytics stack. There is a database, and these are plain SQL against the existing
schema. Run them in this order.

| # | Query | What it changes |
|---|---|---|
| 1 | `SELECT count(*) FROM users;` and `SELECT count(*) FROM exam_attempts WHERE status='submitted';` | **This one can flip #1.** If submitted attempts is 0 — which I expect — §1 stands exactly as written. If it is already 20+, then someone *is* using this, activation is not the problem, and the ranking should be rebuilt around what those users do next. |
| 2 | `SELECT count(*), min(started_at) FROM exam_attempts WHERE status='in_progress' AND started_at < NOW() - INTERVAL 1 DAY;` | Attempts started and abandoned. If this is a meaningful share of all attempts, the **full** offline submit queue (`app-scope-mobile.md` §3.1) moves from item 3's cheap half to a 1-day build at position 2. |
| 3 | `SELECT (SELECT count(*) FROM scheduled_exams), (SELECT count(*) FROM generated_exams), (SELECT count(*) FROM exam_attempts), (SELECT count(*) FROM exam_attempts WHERE status='submitted');` | The whole funnel in one row: scheduled → paper generated (AI spent) → attempt opened → submitted. The gap between column 2 and column 4 is **papers you paid an LLM for that nobody sat**. A large gap makes the generating/instructions screens the suspect, not the exam player. |
| 4 | `SELECT cache_key, hit_count FROM question_cache ORDER BY hit_count DESC;` | The cache multiplier — "the one number" (`unit-economics.md` §6, target ≥18). **Caveat: this only shows live keys**, because the hourly purge at `server.js:267` deletes expired rows and their `hit_count` with them. Treat a low number here as "unknown", not "bad", until item 5's hygiene fix lands. |
| 5 | `SELECT count(DISTINCT user_id) FROM device_tokens;` and `SELECT type, count(*) FROM notifications GROUP BY type;` | How many humans are reachable by push at all, and — critically — whether any `exam_ready` / `test_unfinished` rows exist. **Zero of those two types while attempts exist is positive proof of the enum gap in §1(a)**, i.e. proof that today's push work is inert in production. |
| 6 | `SELECT type, status, count(*), sum(amount) FROM transactions GROUP BY type, status;` | Any successful `contest_enrollment` row is money taken for something unplayable. **A non-zero answer promotes item 4 to the top of the list and converts it from "disable" to "refund".** Any successful `plan_purchase` would be even more surprising and would change everything. |
| 7 | `SELECT target_exams, count(*) FROM users GROUP BY target_exams;` | Which exam the existing signups actually chose. Decides founder-decision 4, and if it contradicts `growth-plan.md` §0.2's IBPS/SSC recommendation, follow the users, not the doc. |

**What I cannot answer from the database, and will not pretend to:** tutor usage (chat is not
persisted anywhere — `misc.js` `chatWithTutor` stores nothing, so the camera-doubt-scan demand
test proposed in `app-scope-mobile.md` §2 is not runnable today), and the Android-vs-web session
split (not instrumented; `device_tokens` per active user is a weak proxy and I am calling it one).
