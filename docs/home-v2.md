# Home v2 — what the Home screen should contain

**Date:** 2026-10-02 · **Author:** PM · **Checked against source on** `feat/mobile-shell`
**Builds on:** `docs/design-system-v2.md` §2 (approved Home), `docs/app-redesign.md` §4.1,
`docs/next-up.md` (priorities). Where this doc departs from §2 it says so and says why.

---

## 0. The decision in one paragraph

Home feels empty because most of the people who will see it have taken zero tests or one, and
the cards that would fill it (trends, averages, per-exam deltas) need history they do not have.
**Adding cards will not fix that, and some of the cards we already show make it worse.** For
example, with one test the same percentage appears three times. The fix is to make the two
things we do hold for a new student personal: **their exam's roadmap** (static data plus the
ticks already in localStorage) and **the topics their last test cost them marks on** (already in
`exam_attempts.answers`, but not sent to Home yet). Everything else gets shorter. Four
honesty bugs on today's Home should ship before any of this (§1).

---

## 1. Fix first: four bugs on today's Home (about 2 hours, no backend)

| # | What is wrong today | Fix |
|---|---|---|
| 1 | A locked account (`users.test_mode = 0`, which is every new signup until PR #8) is shown "Take a mock test · A fresh paper in about 30 seconds" and a blue **Generate New Test** button. Both end in a 403 (`backend/routes/exams.js:91`). | When `data.user.test_mode` is false, replace the start card with the approved Welcome copy ("Mock tests aren't open on your account yet…", `Welcome.jsx:93-97`) and **no button**. `/user/dashboard` already returns `test_mode`, because the auth middleware strips only the hash, OTP and tokens. If PR #8 replaces the flag, bind this check to whatever gate PR #8 uses. |
| 2 | During a live test, Home still offers **Generate New Test** and the Scheduled **Start**. Starting a second paper overwrites `pp_active_exam` (`ExamRoom.jsx:47`). That loses the Resume card and the local answers for the first attempt, and the credit was already spent. | While a session exists and time is not up, hide the Generate button. Disable Scheduled → Start and add the sub-line "Finish your current test first". |
| 3 | The "Start here" footer says "Your scores, **weak topics** and progress appear here". Home has never shown weak topics. | "Your score and the topics you lost marks on appear here after your first test." (This is true once §4 lands. Until then, drop "and the topics…".) |
| 4 | With no tests left, the button is **Get more tests** → `/billing`. Payments return 503 until Razorpay goes live (`payments.js:200`, `next-up.md` item 8), and `app-scope-mobile.md` §1.2 rules out purchase UI in the APK. | Plain text: "You have used your free tests." No link until payments are live. Use one `PAYMENTS_LIVE` const in `frontend/src/config.js`. |

---

## 2. What goes on Home, by state

Elements are ranked by how directly they lead to the next useful action. A state shows only the
rows listed for it.

### State A: new account (0 submitted attempts, no live session)

| Rank | Element | Data source | Notes |
|---|---|---|---|
| 1 | **First-test card** (primary): "Your first {exam} test" · "{TEST_MODE_CAP} questions, marked the way {exam} marks, negative marks included" · "{n} free tests left" · blue **Start a test** → `/schedule` | `data.user.test_mode`, `data.user.tests_remaining`, `data.user.target_exams[0]`, `TEST_MODE_CAP` (`pages/shared.js:12`, which mirrors `TEST_MODE_QUESTIONS`) | Locked account: §1 #1 instead. "5 free tests left" is a good number to show, so show it. |
| 2 | **Scheduled** (only if rows exist) | `data.scheduled_exams` | Unchanged. |
| 3 | **Roadmap card**, see §3 | `ROADMAPS[target]` + `localStorage pp_roadmap_v1_<target>` | Makes a 0-test account personal without inventing anything. |
| 4 | **Two tools**: Ask the AI tutor · Study notes | static; last note from new `localStorage pp_last_note_v1` (§3) | Two rows, not six. |

Cut from A: the "Keep going" line (there is nothing to keep going at yet), the Community row,
the Mentors and Contests rows, the separate Roadmap row (it is now its own card), and the
bottom Generate button (it duplicates rank 1).

### State B: test in progress (`pp_active_exam` holds a session)

This state is layered on top of A or C, whichever applies.

| Rank | Element | Data source |
|---|---|---|
| 1 | **Resume card**: existing `ResumeCard`, dark, the only primary on the screen | `localStorage pp_active_exam` |
| 2 | Everything else from A or C, **minus** anything that starts a paper (§1 #2) | as A/C |

When time is up, the card already switches to "Time is up · Submit". Leave it as it is.

### State C: has history (at least 1 submitted attempt)

| Rank | Element | Data source | Notes |
|---|---|---|---|
| 1 | **Your last test** card: exam name, relative date, score % (30px, `--ink`), `score / max_score`, a 6px stacked bar for correct / wrong / skipped, and a delta chip vs. the previous test in the same exam. Whole card → `/results/:id` | `recent_attempts[0]`: `percentage, score, max_score, correct_count, wrong_count, total_questions, submitted_at, exam_category_id`. Skipped = total − correct − wrong. Delta from the existing `perExam()` | Replaces "Recent performance" for the usual case of one exam. |
| 1a | **Inside that card: "You lost marks on"**, up to 3 topics, each "{topic} · {n} wrong" with a 44px **Notes** button → `/study?exam=…&topic=…` | **New field** `last_wrong_topics` on `/user/dashboard`, see §4 | This is the promise of onboarding screen 1. Hide the block when it is empty. |
| 2 | **Take another test** (blue, 48px, directly under the card) → `/schedule` · sub-line "{n} tests left" | `tests_remaining`, `test_mode` | Moved up from the bottom of the scroll (a departure from §2.7). The next test is the action we want, and it should not sit below the fold. |
| 3 | **Roadmap card**, see §3 | static + localStorage | |
| 4 | **Your preparation**, only when there are 2 or more attempts | `recent_attempts` (existing `weekStats`) | With 1 attempt every number repeats rank 1. If none of the attempts fall in the last 7 days, the label reads "Last test {relative}" rather than showing "0" and "-". |
| 5 | **Recent performance**, only when attempts span 2 or more exams | existing `perExam()` | With one exam it duplicates rank 1. |
| 6 | **Two tools**: Tutor · Study notes | as A | |

Header for every state: greeting, name and bell (unchanged), plus the target chip (unchanged).
**Show the rank chip only once there is a small cohort (`MIN_RANK_COHORT`, 3 in `config.js`).** (The first draft said 20, the percentile bar; the founder wants ranking visible, and 3 is the point at which "Rank 2 of 3" stops being meaningless.) That is the same threshold the backend uses
before it will compute a percentile (`rankings.js:23`). "Rank 1 of 1 on ParikshaPro" is true
and means nothing. The full ranking stays reachable from Analysis and Results.

---

## 3. Cheap wins: only data we already hold

**Roadmap card (frontend only, about 0.5 day).** All 11 exams have a roadmap (`data/roadmaps.js`).
- Move `build()` out of `Roadmap.jsx` into a shared pure module, so Home and the Roadmap screen
  count the same total. Keep the storage key `pp_roadmap_v1_<exam>` exactly as it is.
- No ticks yet: "{total} topics in {stages} stages · Start with: {first topic}". Never show
  "0 of {total}".
- At least 1 tick: "{done} of {total} ticked" with the existing bar style, then "Next on your
  checklist: {subject} · {topic}". This is the first unticked item, walking stages in order
  and subjects in order within each stage.
- Actions: card → `/roadmap/<exam>`. A **Notes** button for the next topic → `/study?exam&topic`.
  `Study.jsx` already prefills from those params, and generating stays the student's own tap.
  Do not show a Notes button for `kind: 'tasks'` items, the same rule `Roadmap.jsx` follows.
- One fine-print line: "Order is our suggestion. Ticks are saved on this phone." That is
  true, because ticks do not sync across devices.
- Accuracy owner: the roadmap content is already marked "not checked against this year's
  notification". **The founder verifies the roadmap for whichever exam the ten students sit
  (`next-up.md` decision 4) before they see it on Home.**

**Last study note (frontend only, about 1 hour).** When `Study.jsx` generates or opens a note,
write `pp_last_note_v1 = { topic, exam, at }`. On Home, the Study notes row's sub-line becomes
"Last: {topic} · {relative}", and tapping it still goes to `/study`, which already lists saved
notes. The tutor has nothing to continue from, because chat is not persisted (`misc.js`
`chatWithTutor`), so its row stays static.

**Static exam tips: not in v2.** The only exam facts in the repo are `EXAM_CONFIGS` and the
roadmaps, and neither has been verified. Some `EXAM_CONFIGS` entries look wrong. For example,
NDA's General Ability Test applies Maths' +2.5/−0.83, and CUET looks like the pre-2025
pattern. **That is a guess, and the founder has to check it against the UPSC and NTA
notifications.** If it is wrong, it is a scoring bug, not a Home problem. A wrong tip on Home
would cost more trust than the empty space it fills. If tips ever come back, each one needs a
source URL and a `last_verified` date, verified by the founder, and only for the exam the
cohort sits.

---

## 4. The one backend change: `last_wrong_topics` (about 0.5 day)

In `GET /user/dashboard` (`backend/routes/misc.js:64`), after `attempts`:
- Run one primary-key read: `ExamAttempt.findByPk(attempts[0].id, { attributes: ['answers'] })`.
  Parse it the way the results route does, because TiDB may return a string.
- Count the entries where `answered && !isCorrect`, grouped by `topic`. Drop empty topics and
  `General`. Return the top 3 as `last_wrong_topics: [{ topic, wrong }]`, or `[]`.
- It makes no LLM call, needs no schema change, and costs one extra indexed read per Home load.
  It returns the caller's own data only. It touches a user-data endpoint, so `reviewer-security`
  must review it (CLAUDE.md).

**Never call these from Home:** `POST /attempts/:id/analyze`, which spends an LLM call for any
attempt not yet analysed, or `GET /attempts/:id/results`, which ships the whole paper and scans
every attempt in the exam.

---

## 5. What not to add

No streak (it counts logins, not study: `auth.js:146-156`), and no weekly goal or "4 / 6 tests"
bar (no target is stored anywhere). No "X% ready", no subject scores, no exam countdown (we have
no exam date and no verified calendar), and no user counts or "students practising now". No
Community, Contests or Mentors rows: the forum has zero posts and the other two are switched
off. The forum is still reachable from Me → Help & community. No "question of the day" or AI tip
either, because each would be a new per-user LLM cost on the most-opened screen.
`users.total_tests` counts papers *started* (`exams.js:255`), so never show it as tests taken.

---

## 6. Layout and length

Use only the existing system: `.ui-card`, `.hm-start-row` (64px rows), `.ui-btn` (48px),
`.hm-chip`, 15px body, lucide icons (`Milestone`, `BookOpen`, `Sparkles`, `Lock`), and no emoji.
Bars use `--good`/`--bad`/`--line` as fills only. Numbers stay `--ink` (see the `tokens.css`
semantic note). New classes take the `hm-` prefix in `screens-home.css`.

| A: new | B: mid-test | C: has history |
|---|---|---|
| Header · target chip | Header · target chip | Header · target chip · rank chip (≥20) · cheer |
| Scheduled (if any) | **Resume** | Scheduled (if any) |
| **First-test card** or locked card | rest of A or C, no start actions | **Your last test** + lost-marks topics |
| Roadmap card | | **Take another test** |
| Tools (2 rows) | | Roadmap card |
| | | Your preparation (≥2 attempts) |
| | | Recent performance (≥2 exams) |
| | | Tools (2 rows) |
| **About 1.3 screens** on a 360×740 phone | Resume above the fold | **At most 2 screens**. A typical 1-exam, 1-test student sees about 1.5 |

---

## 7. Cost, success, risks

- **Effort:** §1 takes about 0.25 day. Home v2 frontend about 1 day, backend about 0.5 day.
  **About 1.75 days in total.** Sequence: ship §1 now. Ship the rest after `next-up.md` items
  1-4, not before them.
- **AI and infra cost per user:** ₹0 extra from Home itself. More students will reach
  Notes, and each note is one Gemini call, the same as today, which is ₹0 inside the
  1,500/day free tier.
- **Success metric:** share of students with exactly one submitted test who start a second
  within 7 days. Measure it with SQL on `exam_attempts` (`next-up.md` §5). The target is
  **≥ 50%**, which is a guess matched to next-up's 4-of-8 bar. Taps on the roadmap card and the
  Notes buttons are not measurable without instrumentation. I am not adding any for this.
- **Risks:** topic tags are model-written free text, so some will be vague. Filter them, and
  hide the block when nothing useful is left. Roadmap ticks live per device. The roadmap content
  is unverified until the founder checks the cohort's exam.
