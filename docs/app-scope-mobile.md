# Mobile app — product scope

**Date:** 2026-10-01 · **Author:** PM · **Status:** recommendation, nothing built
**Companion doc:** `docs/app-redesign.md` (designer) owns navigation chrome, layout and visual
tokens. This doc owns *what is in the app at all*. Where the two disagree, this one is the
input to that one.

Everything below was read from source on `feat/push-diagnostics` on 2026-10-01. Claims about
things that do not exist carry a file:line for the absence.

---

## 0. The one-paragraph version

Seventeen routes ship today. **Nine of them earn a place in the student APK, four are links
buried in Profile, and four should not be in the APK at all** (Contests, Billing, Admin, and
the `/schedule` screen as a separate screen). The only thing the phone can do that the browser
cannot *and* that is worth a solo founder's week is making the promise in
`docs/onboarding-copy.md` Screen 2 literally true: **a test that survives a bad bus-route
signal from start to submitted.** It is 85% built already in `ExamRoom.jsx` and breaks at
exactly one point — submit. Fix that, add device-local exam reminders, cut four screens, and
stop. Everything else in this document is a "no" with a reason attached.

---

## 1. Screen inventory and the cut

### 1.1 What exists

Routes from `frontend/src/App.jsx:78-98`. Nav groupings from
`frontend/src/components/Sidebar.jsx:6-23`.

| # | Route | Component | Works today? | Verdict in the APK |
|---|---|---|---|---|
| 1 | `/login` | `Auth.jsx:30` | yes | **Required**, full-screen, no chrome |
| 2 | `/register` (+ OTP step) | `Auth.jsx:116` | yes | **Required**, full-screen |
| 3 | `/forgot-password` | `Auth.jsx:361` | yes | **Link** from login only |
| 4 | `/reset-password` | `Auth.jsx:281` | yes | **Link** — only reachable from an email |
| 5 | `/dashboard` | `index.jsx:35` | yes | **Tab 1 — Home** |
| 6 | `/schedule` ("New Test") | `index.jsx:173` | gated by `test_mode` | **Not a screen.** Fold into Home as a sheet — see §1.3 |
| 7 | `/exam` | `ExamRoom.jsx` | yes, and it is the best code in the repo | **Required**, full-screen, no chrome, no back |
| 8 | `/results/:id` | `index.jsx:402` | yes | **Destination**, pushed from an attempt or a notification |
| 9 | `/my-tests` | `index.jsx:337` | yes | **Tab 2 — Tests** (merge with the New Test action) |
| 10 | `/ai-tutor` | `index.jsx:1002` | yes, ungated, free | **Tab 3 — Learn** (tutor mode) |
| 11 | `/study` | `index.jsx:741` | yes, ungated, free | **Tab 3 — Learn** (notes mode) |
| 12 | `/forum` | `index.jsx:853` | yes, but zero posts and **no empty state at all** (`index.jsx:982-996` goes spinner → `posts.map`) | **Link from Home.** Not a tab until there are 50 posts |
| 13 | `/notifications` | `index.jsx:1400` | yes | **Link** — bell in the Home header. The OS tray is the real notification centre |
| 14 | `/profile` | `index.jsx:1071` | yes | **Tab 4 — Profile** (referral, badges, settings, logout) |
| 15 | `/contests` | `index.jsx:612` | **no — unplayable** | **Cut from the APK.** §1.2 |
| 16 | `/billing` | `index.jsx:1149` | **no — `/payments/create-order` returns 503** (`payments.js:208`) | **Cut from the APK.** §1.2 |
| 17 | `/admin/*` | `pages/admin/index.jsx` (7 tabs) | yes | **Cut from the APK.** §1.4 |
| — | `/welcome` | not built | — | **Required**, full-screen — see §4 |

That is **four tabs**, not five. There is no fifth thing a student needs at the top level, and
an empty slot is better than promoting Contests into it.

### 1.2 Screens that promise what the product cannot deliver

**Contests — cut the screen, not just the tab.** `backend/routes/misc.js` has four read-only
contest endpoints (`:172`, `:188`, `:199`, `:213`) and **no endpoint that hands an enrolled
candidate a paper or writes a score**. `contests.generated_exam_id`, `contest_enrollments.rank`
and `.score` are declared and written by nothing. So the leaderboard tab
(`index.jsx:711-724`) sorts a column that is always null, and the page header
(`index.jsx:655`) says "Every Sunday • Live Leaderboard • Win Prizes" above an **enroll button
that charges ₹11** (`index.jsx:671`, `:700`). In a browser that is an embarrassing dead page.
In an app store it is a payments complaint and a refund queue. Cut it. `docs/contest-design.md`
§1 is the work that would earn it back.

**Billing — two independent reasons.** First, it cannot transact: no live Razorpay keys means
503 (`payments.js:208`). Second, and the one that outlives the first: **selling digital
subscriptions inside an Android app through a third-party gateway is a Google Play payments
policy question that nobody here has answered.** I am not the person to rule on it and I am
flagging it as a risk, not a finding — but it needs an answer *before* a purchase button ships
in an APK, not after a takedown. Separately, the plan cards currently advertise four features
that do not exist (`index.jsx:1236`, `:1261`, `:1275`, `:1276` — leaderboard, contest entries,
1-on-1 doubt support), already catalogued in `docs/onboarding-copy.md` §5.7.
**Recommendation:** no pricing and no purchase UI in the APK for v1. When keys land, sell on
the website. Profile shows plan status and "Manage your plan on parikshapro.in" and nothing
else.

### 1.3 `/schedule` should not be a screen

Read what the form actually controls (`index.jsx:274-331`):

- **Question count** — three options, two of them permanently disabled, because the backend
  overwrites the choice with 15 (`TEST_MODE_CAP`, `index.jsx:20`; `exams.js:109`). It is a
  picker that cannot pick.
- **Language** — hidden entirely, `MULTI_LANGUAGE` is `false` (`config.js:8`).
- **Difficulty** — four real options.
- **Exam** — eleven real options, but the student already told us in registration
  (`target_exams`, `Auth.jsx:187-196`).
- **When** — Start Now, or Schedule Later.

So on a phone the live decision is *exam + difficulty + go*, with the student's target exam
pre-selected. That is a bottom sheet from Home, two taps, not a scrolling page of cards and
`<select>` elements — which is precisely the "web admin panel" feel the redesign is meant to
kill. Keep "Schedule Later" as a secondary action inside the sheet; it is the only feature in
the product that creates a reason to re-open the app tomorrow (the 5-minute cron at
`server.js:228-259` really does fire a reminder).

While it moves: the 403 → "No tests remaining. Please buy a plan to continue."
mis-mapping at `index.jsx:213` must come with it. 403 is the `test_mode` gate
(`exams.js:168`); 402 is out of credits (`exams.js:169`). Today the one error every new
account is guaranteed to hit tells them to pay a payment system that returns 503.

### 1.4 Does the admin panel belong in the student APK? No.

Four arguments, in descending order of how much I care:

1. **It is in the main bundle for everyone.** `App.jsx:9` imports `Admin` statically, not
   lazily. Every student on a ₹7,000 Android phone downloads and parses seven admin tabs,
   their recharts usage, and the full admin API surface map (`api/index.js:148-163`) to use a
   mock test app. This is the one argument that costs real users something today.
2. **Audience of one, who owns a laptop.** The founder is the only admin. `/admin/users`,
   `/admin/transactions` and `/admin/analytics` are five-column tables
   (`admin/index.jsx` `table-container`) that will never be usable on a 360px screen no matter
   how the designer styles them. Making them phone-friendly is days of work for one person who
   already has a browser.
3. **It is literally the thing the redesign is reacting against.** Tab strips of dense tables
   is the admin-panel feel. Leaving it in and restyling it is paying to keep the problem.
4. The route guard is client-side only (`App.jsx:25-29`) — real enforcement is server-side
   `adminAuth`, so this is *not* a privilege-escalation hole. But it does mean the only thing
   stopping a curious student from seeing the admin UI shell is a `role` field in a JWT-derived
   object in their own browser.

**Recommendation:** exclude `/admin/*` and the sidebar admin link (`Sidebar.jsx:102-109`) from
the Capacitor build. Keep them on the web build, unchanged. If excluding by build flag is more
plumbing than it is worth, the acceptable fallback is `React.lazy` so the admin chunk is never
downloaded by a non-admin — that recovers argument 1 and nothing else.

The one admin capability that genuinely belongs on a phone is "did my push actually send"
(`adminAPI.pushStatus`/`pushTest`, `api/index.js:161-162`). That is two buttons. If the founder
wants them on his phone, they belong in his own Profile screen behind the `role` check, not as
a reason to ship the whole console.

### 1.5 Things to drop from screens that stay

| Where | What | Why |
|---|---|---|
| Home header + stat card (`index.jsx:73`, `:83`), Profile (`index.jsx:1104`) | 🔥 streak | `streak` only increments on a fresh login (`auth.js:151-156`); with a 30-day refresh token it is wrong in all three places. Do not build a streak ring around it. Cut from the app until the backend derives it from attempts. |
| Results score card (`index.jsx:473-474`) | "vs national avg" / "Better than N% of students" | Computed across all attempts, falling back to hardcoded 55/50 with no data (`exams.js:435-445`). With this user count it is invented social proof on the app's single most-screenshotted screen. |
| `/schedule` sub-line (`index.jsx:245`) | "AI generates a unique paper every time • Never repeats" | False. The cache key excludes the user id (`ai.js:147-157`). Replacement copy already written in `docs/onboarding-copy.md` §5.7. |

---

## 2. What the phone can do that the browser cannot

Already shipped and working: FCM push end-to-end (`utils/notify.js`, `native.js:40-102`,
`misc.js:109-165`), screenshot/recording block during exams (`native.js:16-23`,
`ExamRoom.jsx:151-154`), hardware back with a mid-exam guard (`native.js:139-147`,
`ExamRoom.jsx:158-162`), and push deep-links that refuse to yank a candidate out of a live
exam (`native.js:92`). That is a good foundation and it is more than most of this category has.

Ranked by value ÷ effort. **Build A and B. Everything from F down is a no.**

| | Thing | Why it is worth it | Effort | AI cost |
|---|---|---|---|---|
| **A** | **Offline submit queue** | The exam already survives an app kill; it does not survive a dead network at the moment of submit. See §3.1 — this is the whole case for the APK existing. | ~1 day | ₹0 |
| **B** | **Device-local exam reminders** (`@capacitor/local-notifications`) | Today a scheduled-test reminder needs the 5-min cron to fire (`server.js:228`), FCM to deliver, *and* Gmail (`server.js:249`). Gmail's 500/day free cap is free-tier ceiling #4 in `docs/unit-economics.md` §3 and binds at ~385 papers/day. A notification scheduled on the device when the student picks the time needs none of those, works with the backend asleep, and is more reliable than all three. | ~1 day | ₹0 |
| **C** | **Keep the screen awake during `/exam`** | A student reading a long physics question for 90 seconds without touching the glass gets a screen-off and a lock screen, mid-timed-test, on a default-30s Android. Tiny plugin, contained to one `useEffect` next to the existing screen-guard one. | ~0.5 day | ₹0 |
| **D** | **Persist the tutor conversation locally** | `AITutor` holds the whole conversation in `useState` (`index.jsx:1004-1005`) and the server stores nothing. On a phone, where Android kills backgrounded WebViews routinely, a student who switches to WhatsApp to copy a question loses the entire thread. On desktop this is an annoyance; on mobile it is the default outcome. ~20 lines of `localStorage`. | ~0.5 day | ₹0 (it *saves* re-asked questions) |
| **E** | **Native share of a result** (text, not an image) | `ScreenGuard` is deliberately released outside `/exam` so results stay shareable (`native.js:14-15`). Score + exam + referral code (`index.jsx:1135`) into the Android share sheet is the only zero-rupee acquisition loop available to a founder with no marketing budget. Text only — rendering a share *image* with html2canvas on a cheap phone is a different, worse project. | ~0.5 day | ₹0 |
| **F** | Kill the 2-minute notification poll on native (`Sidebar.jsx:42`) | Push already delivers every notification type (`utils/notify.js:17-21`). The poll is redundant battery, data and TiDB request-units on native. Listed as hygiene, not a feature. | ~0.25 day | ₹0 |

**Rejected, with reasons:**

- **Camera "snap a doubt" → tutor.** This is the single most valuable *eventual* mobile
  feature — photographing a question from a book is what students actually do, and it is why
  Doubtnut exists. It is also: a multimodal model call that can never be cached (every photo is
  unique), an image upload path that does not exist anywhere in this codebase (no upload
  endpoint, no object storage on free tier), and an OCR quality problem on cheap cameras in bad
  light that *is* the product rather than a feature of it. **This is a guess, and here is the
  cheap test:** ask analyst-data what fraction of `/tutor/chat` messages are a pasted
  full-length question rather than a short doubt. If students are already typing out whole
  questions, the demand is proven and the feature is worth costing properly. If they are not,
  the camera does not create the behaviour.
- **Voice input / Hindi ASR.** `MULTI_LANGUAGE` is off, the tutor replies in English, and
  Hinglish ASR is uneven. Wrong order — Hindi output first, voice input much later, if ever.
- **Biometric or PIN unlock.** There is nothing in this app worth locking and it adds a tap to
  every cold start.
- **Home-screen widget.** Native Android work, no web analogue, no evidence anyone wants it.
- **In-app chat support.** There is no human to staff it. The Elite plan already promises
  "1-on-1 doubt support" that does not exist (`index.jsx:1276`); do not add a second surface
  for the same lie.
- **PDF export of notes.** No PDF generation exists anywhere in the backend.

**One hygiene item that is not a feature but will hurt without it:** a version check on app
start against `/api/health`, with a "please update" interstitial. `native.js` already defends
against "an older APK without the plugin" in three places (`:21`, `:58`, `:121`) — that pattern
only scales so far, and an APK in the wild with a broken assumption and no way to tell the user
is a bad afternoon. ~15 lines.

---

## 3. Offline

### 3.1 The thing that is 85% built and breaks at one point

`ExamRoom.jsx` is already an offline-first screen and it was clearly built by someone who had
thought about this:

| Already true offline | Where |
|---|---|
| The paper, the answers, the marked flags and an **absolute deadline** are in `localStorage` | `ExamRoom.jsx:11-14`, `:30-50` |
| Local copy is rewritten on every single answer change — not on a timer | `ExamRoom.jsx:126-129` |
| The clock is driven by `deadline - Date.now()`, so it cannot drift or be reset by a reload | `ExamRoom.jsx:110-122` |
| Server autosave failures are swallowed on purpose; a throttled `/progress` does not even toast | `ExamRoom.jsx:139-140`, `api/index.js:26-31` |
| A re-`/start` returns the saved progress instead of a second attempt and a second charged credit | `exams.js:240-263`, `:265-274` |
| In a Capacitor build the app shell itself is on-device, so the app opens with no network at all | `capacitor.config.json:4` |

**And then submit posts to the network** (`ExamRoom.jsx:181`). On failure it toasts
"Submission failed", clears `submitting`, and leaves the student on a screen that — as the code
comment at `:189-191` says outright — **has no exit of its own**. A student who finishes a
15-question test on a bus in a dead zone is trapped in an exam room with a 0:00 clock, and the
only thing they know is that it failed. Their answers are, in fact, perfectly safe. Nothing
tells them that.

> ### Spec: offline submit queue
>
> **Problem** — A student who finishes a test without signal is stuck on the exam screen with
> no exit and no idea whether their work survived.
> **Target user** — Every Android student on mobile data; acutely, the bus/train/hostel-corridor
> segment that is the only honest reason this app beats a browser tab.
> **Hypothesis** — If finishing a test offline ends in "Submitted — we'll send your result when
> you're back online" instead of a red toast, the started-but-never-submitted attempt rate goes
> to roughly zero, and so does the credit-burned-with-nothing-delivered rate.
> **Scope — in:** mark the attempt submitted locally; release the student to Home with a
> persistent "1 test waiting to send" chip; retry on app foreground and on connectivity regain;
> on success, navigate to results and fire the existing `result_ready` notification path. The
> 400 "already submitted" and 404 cases are already handled correctly (`ExamRoom.jsx:192-197`)
> and should be reused unchanged.
> **Scope — out:** no background service, no WorkManager, no sync engine. Retry on foreground
> is enough; nobody needs their result delivered while the app is closed.
> **User flow** — Submit → local write → "Saved on your phone. We'll send it the moment you're
> online." → Home with chip → app foregrounded with signal → silent POST → push/in-app
> "Results ready".
> **Success metric** — `SELECT count(*) FROM exam_attempts WHERE status='in_progress' AND
> started_at < NOW() - INTERVAL 1 DAY` trends to ~0. One query, no analytics stack. Secondary:
> `total_tests` incremented minus submitted attempts — credits charged for nothing delivered.
> **Risks** — (1) `time_taken_seconds` is computed at *send* time
> (`ExamRoom.jsx:180`), so a queued submit retried an hour later would record a 60-minute test.
> **Freeze it at the moment the student taps submit.** (2) A queued submit plus the server's
> existing resume path must not produce two results — it will not, because `/submit` on an
> already-submitted attempt 400s and the client already routes that to results. (3) A student
> who clears app data loses the queue. Acceptable.
> **Effort** — ~1 day, frontend only. No schema change, no new endpoint, ₹0 AI.

### 3.2 Worth doing after that, cheaply

- **Cache opened study notes on the device.** `/study/notes` lists without `content` and the
  full note is fetched on tap (`index.jsx:764-772`, `misc.js:349`). Notes are static text
  a student re-reads passively — the single best fit for bus study in the whole product, and
  the content is already generated and paid for. Write each opened note to local storage, serve
  it from there when the fetch fails. ~0.5 day.
- **Cache the last-known dashboard and the last N results payloads.** Today
  `userAPI.dashboard().catch(() => {})` (`index.jsx:59`) swallows the failure, `data` stays
  null, and an offline student is shown a Home screen reading **0 tests taken, 0% average** as
  if it were fact. That is worse than an error. Minimum viable: cache the last successful
  response, render it with an "offline — last updated …" marker, and never render zeros you did
  not receive.
  **Honest cost note:** `CLAUDE.md` lists TanStack Query in the stack, but `pages/index.jsx`
  fetches with raw `useEffect` + axios on every screen. So there is no query cache to persist —
  this has to be hand-written per screen. ~1 day for Home + Results, not an afternoon.

### 3.3 Honestly out of reach — do not promise these

| | Why |
|---|---|
| **Generating a paper offline** | Generation is a server-side LLM call (`exams.js:215`). Not a hard problem; an impossible one. |
| **"Download 5 papers for the journey"** | Technically just five `/start` calls. But `/start` **decrements the credit at generation time** (`exams.js:249`), so prefetching bills the student for tests they may never sit; it fires five generations against the Gemini RPD ceiling that `docs/unit-economics.md` §3.2 names as free-tier break #3; and the cached papers would be byte-identical to what every other user gets in the same 6-hour window anyway. **Reject.** This becomes cheap and obvious the day a pre-generated question bank exists — `docs/olympiad-design.md` §1 proposes exactly that architecture, and offline paper packs should be sequenced behind it, not before it. |
| **Offline AI tutor** | Same reason as generation. |
| **Offline forum** | Read-cache is easy; the value at zero posts is zero. |
| **A real offline-first sync layer** (service worker, IndexedDB mirror, conflict resolution) | Weeks of work for a solo founder to replace about 200 lines of targeted `localStorage` that already exist and already work. |

---

## 4. First-run

`docs/onboarding-copy.md` (CMO, 2026-09-30) specifies three screens at `/welcome`, protected,
with no `AppLayout` — the same wrapper shape as `/exam`. **That shape is exactly right for the
app and should not change.** The copy holds up too: Screen 1 promises topic-level diagnosis
(true), Screen 2 promises the test survives the phone (true — and §3.1 is what keeps it true
all the way to submitted), Screen 3 tells the truth about the `test_mode` gate (still the gate,
`exams.js:168`).

**Where it sits in the mobile flow:** OTP verified → `/welcome` (full-screen, no tab bar) →
Screen 3's two exits land on the **Learn tab** (tutor) or **Home**. The two cards on Screen 3
currently point at `/ai-tutor` and `/study` as buried pages; in the new IA they are two modes
of one tab, so the cards become "open Learn", which is a stronger handoff, not a weaker one.

### 4.1 The one thing in it that no longer fits

**It has no push-permission screen, because it was written for the web.** On Android 13+,
`initPush` fires the system permission dialog on app start as soon as a token exists
(`native.js:44`, `:55-56`), with zero context — and the code correctly notes that **a denial is
permanent for that install** (`native.js:32`, `:56`). One shot, spent cold, at the worst
possible moment.

Recommendation: the ask moves inside onboarding, as the last beat of Screen 3 or a fourth
screen, and `initPush` is called *only* after the student taps through it. The copy is one line
and it should name the two things a push is actually for, both of which exist and work today:
**"We'll remind you 30 minutes before a test you scheduled, and tell you when your result is
ready."** (Reminder: `server.js:247`. Result: `exams.js:394`.) Nothing about streaks, nothing
about offers. ~0.5 day including moving the `initPush` call site.

### 4.2 Two smaller mismatches

- **Hardware back on Screen 1.** The doc requires that back on Screen 1 does nothing and must
  not drop the student to `/login`. The default handler sends `history.back()` whenever
  `canGoBack` is true (`native.js:143-146`), and arriving from `/register` makes that true. So
  this needs an explicit guard on `/welcome` — the same event-dispatch pattern already used for
  `android-back-during-exam` (`native.js:139-142`). It is three lines, and it will be missed if
  nobody writes it down, so: it is written down.
- **Sequencing.** The doc's §5 empty-state copy and §5.7 string fixes are, today, one-line
  swaps against specific lines in `pages/index.jsx`. After the redesign refactors that file
  those line references are gone and the same changes become a merge exercise.
  **Land the copy fixes before the redesign touches those screens, not after.** They are
  independent, risk-free, reviewable in ten minutes, and they are the difference between a new
  user's first error message being honest or being a lie about payment.

### 4.3 Answering the doc's open questions, from the app's side

- **Q2, "should Contests stay in the sidebar?"** — No. Cut the screen from the APK entirely
  (§1.2), not just the nav item.
- **Q4, `MULTI_LANGUAGE` on or off?** — Off for this redesign. See §5, item 5. It is not free.

---

## 5. What NOT to build

The useful part. Each line is a deliberate deferral with its price named.

1. **Do not restructure `ExamRoom`'s state logic — restyle it only.** The comments in that file
   document at least five already-fixed bugs: router-state-vs-localStorage resume wiping every
   answer on refresh (`:20-29`), a stale-closure auto-submit posting an empty answer set
   (`:68-72`), an inline grid style beating the mobile media query and leaving the question
   column 135px wide (`:302-303`), the dead-attempt reload loop (`:188-191`), and the double-start
   double-charge on the server side (`exams.js:240-242`). A rewrite re-opens all of them, in the
   one screen where a bug costs a student a paid attempt. The genuinely phone-hostile part is
   the question palette, which is a desktop side panel (`:348-385`) — that is a contained,
   well-bounded change and it is the only structural change I would sign off on here.
   **Cost of deferring the rest:** the exam screen keeps looking slightly less polished than the
   rest of the app for one release.
2. **Do not ship Contests.** **Cost:** loses the "Weekly All-India contests" claim the Billing
   and marketing copy wants. It was never deliverable — `misc.js` has no endpoint that starts a
   contest paper. Deferring costs a claim, not a feature.
3. **Do not ship Billing or any pricing UI in the APK.** **Cost:** ₹0 today, because
   `/payments/create-order` 503s (`payments.js:208`). The day keys go live, the cost is that
   purchases happen on the website instead of in the app — a worse funnel, but a known one, and
   a far better position than discovering the Play payments policy from a takedown email.
4. **Do not ship olympiads into the app.** `docs/olympiad-design.md` is a backend question-bank
   project; the mobile surface is a picker change at the very end of it. Adding 44 exam
   configurations to a phone picker is the opposite of the redesign's goal.
   **Cost:** the founder's stated wish waits for the bank, which it has to anyway.
5. **Do not flip `MULTI_LANGUAGE` as part of the redesign.** It looks free — one boolean in
   `config.js:8` — and it is the strongest true differentiator available for a Hindi-first
   mobile audience. It is not free. `docs/unit-economics.md` §1.5 and §5 are unambiguous:
   translation is written per-attempt, is **the only truly per-user AI cost in the system**,
   costs ~₹2.67 per 15-question paper (2× the cost of generating it), and §4.2 shows the ₹49
   plan goes **loss-making** if every paper is translated. The ~30-line fix is to cache the
   Hindi paper against the exam cache key (§5 lever 1) — that is a backend PR, and the flip
   belongs behind it. **Cost of deferring:** the best available differentiator stays off for one
   more cycle. Shipping it blind costs money per user, forever, and is very hard to walk back
   once students have seen Hindi.
6. **Do not build a tablet or landscape layout.** Portrait, one breakpoint, cheap phones.
7. **Do not build any of the rejected items in §2** — camera doubt scan, voice input,
   biometrics, widgets, in-app support chat, PDF export.
8. **Do not add any new AI-calling surface in this redesign.** Every new entry point to the
   tutor or the note generator is a new line in the unit economics and a new draw on a free tier
   that `docs/unit-economics.md` §3.2 says already breaks at **2–3 concurrent users** on Gemini
   RPM. The redesign should move AI access around, not multiply it.

---

## 6. What I do not know, and the cheapest way to find out

I have ranked by argument, not by evidence, because there is no evidence yet — the product is
pre-revenue, mock tests are gated behind a hand-flipped `test_mode` flag, and
`docs/unit-economics.md` marks every usage figure in it `[EST]`. I am not going to dress that
up.

Four numbers would change the order above, and three of them are a single SQL query against the
existing schema — no analytics product, no tracking SDK, no new table:

| Question | Query | Changes what |
|---|---|---|
| How many attempts are started and never submitted, and how old are they? | `exam_attempts WHERE status='in_progress'` grouped by age | Whether §3.1 is the top priority or the second one |
| How many credits were spent on attempts that produced no result? | `users.total_tests` vs count of submitted attempts | The same, in rupees |
| Are students pasting whole questions into the tutor? | sample of `/tutor/chat` message bodies | Whether the camera doubt-scan demand is real (§2) |
| What fraction of sessions are Android at all? | not instrumented today | Whether any of this is the right project |

The fourth one has no cheap answer from the current schema. The cheapest honest proxy is
`device_tokens` rows per active user — it is a weak proxy and I am calling it one.

**Ask analyst-data for the first three before the first commit.** If attempts-never-submitted
is zero because nobody has taken a test yet, then the correct reading of this entire document
is that the app redesign is premature and the `test_mode` gate is the real backlog.
