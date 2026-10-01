# Mobile app — design spec

**Date:** 2026-10-01 · **Author:** Designer · **Status:** spec, nothing built
**Companion doc:** `docs/app-scope-mobile.md` (pm-product) owns *which screens exist*. This doc
owns *what is on them, how they are navigated, and what they are made of*. Where the two
disagree, that one wins and this one changes.

Everything below was read from source on `docs/app-redesign-inputs` on 2026-10-01. Copy is
left as slots for `cmo`; where `docs/onboarding-copy.md` already has the string, I point at it
rather than inventing a second version.

---

## 0. The one-paragraph version

The app does not look like an admin panel because the fonts are the wrong size. It looks like
an admin panel because **every screen opens with a 40px all-caps title and a grid of statistic
cards**, because **navigation is a hamburger drawer**, because **secondary text is 11–13px in a
colour that fails contrast**, because **hover is the only feedback any control gives**, and
because **a chart library renders a four-point line graph on a 360px card**. The fix is
structural and it mostly makes type *smaller at the top and larger at the bottom*: kill the
display headings, raise body text to a real reading size, replace the drawer with four tabs and
one draggable sheet, replace hover with press, and put the one thing a student came for — start
a test, or see what I got wrong — in the lower half of the first screen. Twelve of the changes
in this document are CSS. The two that are not are the tab shell and the exam question palette.

---

## 1. Diagnosis — why it reads as a web admin panel

Nine specific things, in the order a student meets them.

**1.1 A hamburger drawer with three labelled sections.**
`Sidebar.jsx:6-23` is a desktop nav — "Main / Learn / Account", ten destinations, a user
mini-card, a theme toggle, a logout button — slid in from the left on a phone
(`global.css:238-247`). A drawer is what you build when you have more destinations than fit.
We have four. The drawer is also the only navigation: `App.jsx:52-57` renders a top bar whose
entire content is a ☰ and a wordmark. Every journey starts with a top-left tap, which rule 1
of my brief says is the tap students do not make.

**1.2 Every screen opens with a 40px all-caps display title.**
`.page-title` is `Bebas Neue / 40px / letter-spacing 2px` (`global.css:63`), used as
`SCHEDULE EXAM` (`index.jsx:245`), `MY TESTS` (`:354`), `📊 RESULTS` (`:463`),
`MY PROFILE` (`:1094`), `🔔 NOTIFICATIONS` (`:1435`). On a 360px screen that is one and a half
lines of shouting telling the student which page they are on — which the tab bar should be
telling them, for free, permanently. Native apps do not caption themselves.

**1.3 Statistic grids above the fold.**
Home opens with `grid-4` of four `.stat-card`s, each a 40px Bebas number
(`index.jsx:80-85`, `global.css:97`), which `global.css:296` reflows to 2×2 on a phone. Results
opens with an 88px percentage (`index.jsx:471`) next to a `grid-3` of six more stat cards
(`:476-483`). Profile has three (`:1109-1113`). This is the shape of a BI dashboard. One of
the four Home numbers is a streak the backend cannot compute (`docs/app-scope-mobile.md` §1.5).

**1.4 Secondary text is 11–13px, in a colour that fails contrast.**
`--muted: #7070a0` on `--surface: #12121a` is **4.06:1**. Against the page `--bg: #0a0a0f` it is
4.42:1. WCAG AA wants 4.5:1 for anything under 18.66px, and `.text-xs` is **11px**
(`global.css:171`) and `.text-sm` is **13px** (`:170`). Dates, topics, section labels, badge
descriptions, chart axes, "{n}Q • {difficulty}" — nearly all of the actual information on
these screens — are rendered below the legibility floor, on a cheap phone, on a bus. This is
the single most consequential finding in this document and it is the opposite of the
"bade bade fonts" problem: the display type is too big *and* the reading type is too small.

**1.5 Hover is the only feedback, and on Android it sticks.**
`.card-hover:hover` lifts a card 3px and drops a 40px shadow (`global.css:79`). `.option:hover`
tints an exam answer (`:195`). `.nav-item:hover`, `.btn-primary:hover` (translateY -1px),
`.table tr:hover`, `.btn-secondary:hover` — eleven hover rules, zero `:active` rules. On a
touchscreen Android WebView, `:hover` latches on tap and stays until you tap elsewhere, so
during an exam the last option you touched stays highlighted as though it were selected. There
is no press state anywhere in the product.

**1.6 Desktop form controls.**
`<select className="input select">` appears on Schedule (difficulty, question count, language —
`index.jsx:279-298`), My Tests (a 160px-wide filter dropdown pinned to the right of a page
header, `:355-358`), Study (exam picker, `:783`), Forum (exam picker, `:969`) and Profile
(`:1116`). A native `<select>` on Android opens a system dialog that looks nothing like the
app, and a 160px-wide one floated right of a title is a toolbar — the admin-panel gesture
exactly.

**1.7 A charting library on a 360px card.**
Home renders a recharts `LineChart` in a `ResponsiveContainer` at 180px tall with up to ten
points (`index.jsx:92-100`). Results renders a `BarChart` whose axis labels had to be
abbreviated to initials to fit (`:396-400`, `:502`). recharts is ~100KB gzipped and it is in
the Home chunk, on a phone, for a graph nobody can read. Results earns a chart. Home does not.

**1.8 Tables and side panels that cannot survive 360px.**
`.table-container` with `overflow-x: auto` (`global.css:220`) means horizontal scrolling inside
a vertical screen. `.exam-room` is `grid-template-columns: 1fr 240px` (`:184`) — a desktop side
panel — and the phone fallback stacks the question palette *below* the question
(`:303-307`), so during a timed test, jumping to question 9 means scrolling past the options
and the action row first.

**1.9 Emoji as the icon system.**
🚀 📋 🏆 📚 🤖 💬 🔔 💳 👤 🛡️ in the nav (`Sidebar.jsx:8-21`), ⚙️🔬⚕️🏛️ per exam
(`index.jsx:11`), and emoji inside button labels on nearly every screen. Emoji render at the
OS's own size and weight, cannot inherit colour, differ across Android versions, and read as
"a web page written quickly". `lucide-react` is already a dependency (`package.json:21`, used
for exactly two icons at `index.jsx:9`). Switching costs nothing and buys a lot.

**What is already right, and I am not touching:** the dark base palette and the warm accent;
the absolute-deadline exam clock; the localStorage mirror; the screenshot guard; the
back-button exam guard; `scrollbar-gutter: stable` (`global.css:61`); the `shortSection`
abbreviation; `100dvh` on the exam screen (`ExamRoom.jsx:277`). Somebody was paying attention.

---

## 2. Architecture — how the mobile shell should be structured

**This is the decision `dev-frontend` has to live with, so here it is first and in full.**

### 2.1 The call

**Split `pages/index.jsx` into one file per screen. Share the screen components between web and
native. Diverge the shell and the route table. Read `Capacitor.isNativePlatform()` exactly
once, at the route table, and never again for layout.**

### 2.2 Why not the alternatives

**(a) Keep one file, one route table, mobile-first CSS.** This is today. It cannot work,
because the APK must not contain Billing, Contests or Admin (`docs/app-scope-mobile.md` §1.2,
§1.4) and `App.jsx:7-10` imports all of them statically. It also cannot work socially: a
1,456-line module is a file two agents cannot edit in the same week, and every one of the nine
diagnoses above has to be fixed inside it.

**(b) A parallel `pages/mobile/` tree.** Rejected. Ten screens become twenty; every backend
field rename is made twice; the web copy rots because nobody uses it and the native copy rots
because nobody reviews it. For a solo founder this is the failure mode, not the plan.

**(c) The chosen shape.** One component per screen in its own file, two shells, two route
tables chosen once at boot.

### 2.3 The shape, concretely

```
frontend/src/
  shell/
    AppLayout.jsx     // web — today's sidebar layout, moved, otherwise unchanged
    MobileShell.jsx   // native — header slot + <Outlet/> + <TabBar/>, nothing else
    TabBar.jsx
    Sheet.jsx         // the ONE bottom-sheet primitive (§5.2)
    Skeleton.jsx      // the ONE loading primitive (§7.1)
    BackButton.js     // the hardware-back arbiter (§3.3)
  routes.jsx          // builds the tree; the only file that reads isNativePlatform()
  pages/
    Home.jsx  MyTests.jsx  Results.jsx
    LearnNotes.jsx  NoteDetail.jsx  Tutor.jsx
    Profile.jsx  Notifications.jsx  Forum.jsx  ForumPost.jsx
    Billing.jsx  Contests.jsx        // web-only, not registered on native
    ExamRoom.jsx                     // unchanged location
```

`routes.jsx`:

```js
const NATIVE = Capacitor.isNativePlatform();
const Shell  = NATIVE ? MobileShell : AppLayout;
// Billing / Contests / Admin routes are only pushed into the array when !NATIVE
```

Every route is `React.lazy`. That is required anyway to keep Admin out of the APK, and it also
fixes the web build, where `App.jsx:7-10` currently puts eleven screens plus recharts plus the
full admin API surface into one chunk that a student on a ₹7,000 phone downloads to take a mock
test (`docs/app-scope-mobile.md` §1.4, argument 1).

### 2.4 The rule that makes this survive

**All *layout* branching is `@media (max-width: 768px)`. Never `isNative`.**

Reasons, in order:

1. A mobile web visitor gets the good layout for free. The founder gets a second platform at
   zero cost.
2. `qa-functional` can test the entire mobile design in a desktop browser at 360px, on a branch,
   before an APK exists. If layout keys off `isNative`, they cannot, and every visual bug needs
   a device build.
3. Platform is not screen size and never has been.

`isNative` is read in exactly three places in the finished app: `routes.jsx` (shell + which
routes exist), `native.js` (already, unchanged), and a `haptics.js` helper that no-ops off
native. That is the whole budget.

### 2.5 The three screens that genuinely diverge

Home, Results and ExamRoom differ *structurally* between wide and narrow — a side panel versus
a sheet is not something CSS can do. Those three use a `useIsCompact()` hook (a
`matchMedia('(max-width: 768px)')` subscription, ~10 lines) and branch on the result. Three
call sites in the app. If a fourth appears, push back on it.

### 2.6 Sequencing note for `dev-frontend`

**Step 0 of the build is a pure file split with zero visual change**, in its own PR, reviewed in
ten minutes. And per `docs/app-scope-mobile.md` §4.2, the `docs/onboarding-copy.md` §5.7 string
fixes land *before* that split, while the line numbers in that doc are still valid.

---

## 3. Navigation

### 3.1 The four tabs

A 56px bar + `env(safe-area-inset-bottom)`, pinned, `--surface` at 92% opacity over a 12px
backdrop blur, 1px top border `--border`. Four items, each a 24px `lucide-react` icon over an
11px/600 label, each a full-height 48px+ target. Active = `--accent` icon and label; inactive =
`--muted` (the corrected one, §6.1). No badge counts except the Home bell, which is in the
header, not the bar.

| Tab | Route | Icon | Contents |
|---|---|---|---|
| **Home** | `/dashboard` | `house` | Resume · start a test · next scheduled · last result (§4.1) |
| **Tests** | `/my-tests` | `clipboard-list` | Scheduled + every submitted attempt (§4.2) |
| **Learn** | `/learn/notes` | `book-open` | Segmented: Notes \| Tutor (§4.4) |
| **Profile** | `/profile` | `user` | Identity, referral, settings, logout (§4.5) |

Tab navigation uses `navigate(path, { replace: true })`. Tabs are peers, not a history stack —
switching Home → Tests → Learn → Home must not leave three entries to walk back through.

**Re-tapping the active tab** scrolls its list to top. If already at top, it is a no-op. (Not a
pop-to-root — none of these tabs has a stack deep enough to need one.)

The tab bar is **absent** on: `/exam`, `/login`, `/register`, `/forgot-password`,
`/reset-password`, `/welcome`.

### 3.2 Push vs sheet

**Pushes** (full screen, own header with a back chevron, normal history entry):
`/results/:id`, `/learn/notes/:id`, `/notifications`, `/forum`, `/forum/:id`.

Note `/forum/:id` is new. Today the post detail is a conditional render inside `Forum`
(`index.jsx:919-954`) with its own in-page Back button — which means hardware back leaves the
forum entirely instead of returning to the list. Making it a route is the only structural
change Forum gets.

**Sheets** (overlay, no route change, dismissible by drag / backdrop / hardware back):

| Sheet | Opened from | Contents |
|---|---|---|
| **New test** | Home primary card; Tests header | exam · difficulty · Start. Schedule-later inside it (§5.1) |
| **Filter tests** | Tests header | exam-category chips — replaces the `<select>` at `index.jsx:355` |
| **New notes** | Learn/Notes header | exam · topic · quick-topic chips — replaces the always-open card at `index.jsx:778-798` |
| **Question palette** | Exam header chip | the existing palette markup, relocated (§9.1) |
| **Edit profile** | Profile → Edit | name, target exams |

**Not a sheet:** the exam submit confirmation stays a centred modal (`ExamRoom.jsx:389-410`).
A sheet is a thing you flick away; a submit confirmation should feel like a stop. It is also
inside the restyle-only file and I am not changing its mechanics.

### 3.3 Hardware back — the exact behaviour

`native.js:139-147` today does: exam guard first, then `canGoBack ? history.back() : exitApp()`.
The exam guard is correct and **stays first, unchanged**. The fallback is wrong for a tab app
— with `replace`-based tabs, `canGoBack` is false at every tab root, so back would exit the app
from the Tests tab with no warning.

Replace the fallback with a cancellable dispatch, keeping the same pattern the exam guard
already uses:

```js
App.addListener('backButton', ({ canGoBack }) => {
  if (window.location.pathname === '/exam') {              // UNCHANGED
    window.dispatchEvent(new CustomEvent('android-back-during-exam'));
    return;
  }
  const e = new CustomEvent('pp-android-back', { cancelable: true });
  if (!window.dispatchEvent(e)) return;                     // something handled it
  if (canGoBack) window.history.back();
  else App.exitApp();
});
```

Anything that owns the back gesture adds a listener and calls `preventDefault()`. Handlers run
newest-first by registration order, so the topmost sheet wins.

| Where | Hardware back does |
|---|---|
| `/exam` | Unchanged — dispatches `android-back-during-exam`; `ExamRoom.jsx:158-162` opens the submit modal. **Never leaves.** |
| Any sheet open | Closes the top sheet only. `preventDefault()`. |
| Any modal open | Closes the modal. `preventDefault()`. |
| Home (tab root) | First press: toast "Press back again to exit". Second within 2s: `exitApp()`. |
| Tests / Learn / Profile (tab root) | `navigate('/dashboard', { replace: true })`. |
| `/results/:id`, `/learn/notes/:id`, `/notifications`, `/forum`, `/forum/:id` | Pops to the parent (default `history.back()`). |
| `/welcome` | Swallowed — `preventDefault()`, do nothing. Required by `docs/app-scope-mobile.md` §4.2; without it, arriving from `/register` makes `canGoBack` true and back drops a brand-new user onto `/login`. |
| `/login` | `exitApp()`. |
| `/register`, `/forgot-password` | Back to `/login`. |

`Sidebar.jsx` and the drawer in `App.jsx:52-66` do not exist on native. They stay on web.

---

## 4. Screen by screen

Sizes refer to the tokens in §6. Every element names the API field it is bound to; anything
with no field behind it is called out as a cut.

### 4.1 Home — `/dashboard`

**Data:** `userAPI.dashboard()` → `{ user, recent_attempts[], scheduled_exams[], avg_score,
unread_notifications }` (`backend/routes/misc.js:52`). `useAuth().user` for `name`,
`tests_remaining`, `target_exams`, `referral_code`. `localStorage['pp_active_exam']`
(`ExamRoom.jsx:11`) for the resume card.

Top to bottom:

1. **Header**, sticky, 52px + `safe-area-inset-top`.
   Left: greeting, 17px/600 — copy slot, `cmo`, ≤24 chars incl. `user.name.split(' ')[0]`.
   Right: a 48px bell button, `lucide` `bell`, with a 6px `--accent` dot when
   `data.unread_notifications > 0` (bind to that field — it is already in the payload, so the
   native build needs no separate notification poll; see §8.3). Tap → push `/notifications`.
   **Cut:** the wordmark, the ☰, and the meta line at `index.jsx:72-74`
   ("Target: JEE • FREE Plan • 🔥 n day streak"). Target exam and plan are settings; they live
   in Profile. The streak is dead (`docs/app-scope-mobile.md` §1.5).

2. **Resume card** — *conditional, and the most valuable thing on this screen.*
   Renders only when `pp_active_exam` holds a session. Bind: `session.examData.exam_title`,
   `Object.keys(session.answers).length` / total questions, and time left from
   `session.deadline - Date.now()`. Accent left rail, 14px radius.
   Primary button "Resume test" → `navigate('/exam')` **with no router state** — `ExamRoom`
   falls back to `readStore()` at `:49` and reconstructing state would re-run the `:30-50`
   branch against a stale `answers`.
   If `deadline < Date.now()`: label becomes the time-up variant and the button still goes to
   `/exam`, where the auto-submit path takes over. Copy slot, `cmo`.
   This does not exist today. A student who backgrounded a test has no way back into it from
   any screen.

3. **Pending-submit chip** — *conditional, slot only.* When the offline submit queue ships
   (`docs/app-scope-mobile.md` §3.1), one 44px row: "1 test waiting to send", tap retries.
   Reserve the slot now; do not build it in this redesign.

4. **Primary action — "Start a test"**, full-width, 56px, `--accent`, black label, 14px radius,
   positioned so it falls in the lower half of the first fold. Opens the New-test sheet (§5.1).
   Sub-line, 13px muted: `{user.tests_remaining} tests left`.
   When `tests_remaining === 0`: button disabled, sub-line points at the website. **No pricing
   and no purchase UI** (`docs/app-scope-mobile.md` §1.2). Copy slot, `cmo`.
   Not a floating action button: a FAB over a scrolling list collides with the tab bar and is a
   Material veneer on a layout that is not Material. A card that can say what it will start is
   clearer.

5. **Next scheduled** — only when `scheduled_exams` has a `status === 'pending'` row.
   Max two rows, each 64px: `EXAM_LABELS[exam_category_id]`, relative time from `scheduled_at`,
   `difficulty` as a pill, and a Start button calling `examAPI.start(s.id)` exactly as
   `index.jsx:42-56` does. Third and beyond: a "See all" row → Tests tab.
   **Cut:** the card header, the `+ Schedule` button and the nested empty state
   (`index.jsx:110-120`) — three layers of chrome around one fact. When there is nothing
   scheduled, the section is absent, not empty.

6. **Last result** — `recent_attempts[0]` only, one 88px card.
   `exam_name` 15px/600 · `percentage`% at 28px/700 in the band colour (§6.2) · a 6px stacked
   bar of `correct_count` / `wrong_count` / (`total_questions` − answered) in green/red/muted ·
   `submitted_at` relative, 13px muted. Whole card tappable → `/results/{id}`.
   Below it one 44px row: "All tests →" → Tests tab.
   **Cut:** the list of ten attempts (`index.jsx:149-166`) — that is the Tests tab's entire job.
   **Cut:** the two per-row badges and the per-row "View →" button. The row is the button.

7. **Learn row** — one 56px row with an icon, "Ask the AI tutor" → `/learn/tutor`.
   Deliberately *not* personalised: `recent_attempts` excludes `answers`
   (`misc.js:43`), so Home cannot name a weak topic without a second request, and inventing one
   is the mistake this product has already made once.

8. **Community row** — one 56px row → `/forum`. Shown unconditionally; the honesty burden sits
   on Forum's empty state (§7.2), which today does not exist at all.

**Cut from Home entirely:**
- The `grid-4` stat cards (`index.jsx:80-85`). Streak is fabricated; Tests Left moved into the
  start card; Tests Taken and Avg Score move to the Tests tab header where they have context.
  Four 40px display numbers in a 2×2 grid is the admin panel, in one component.
- The recharts `LineChart` (`index.jsx:92-100`). Ten points at 180px on a 360px card is not a
  readable chart, and it drags recharts into the Home chunk. The trend becomes a 40px inline-SVG
  sparkline in the Tests header (§4.2), drawn from `stats.attempts_trend[].percentage` with no
  library.

**First-run Home** (no attempts, nothing scheduled, no session): header + start-test card +
Learn row. Nothing else. No zeros, no placeholder charts, no empty cards with headers.

### 4.2 Tests — `/my-tests`

**Data:** `examAPI.attempts({ page, limit: 20 })` → `{ attempts, total, page }`
(`backend/routes/exams.js:555-570`, submitted only). `examAPI.scheduled()` for the pending list.
`userAPI.stats()` → `attempts_trend[]` for the sparkline (`misc.js:100`).

1. **Header**, sticky: "Tests" 17px/700 on the left; on the right a 48px filter icon button
   (`lucide` `sliders-horizontal`) opening the filter sheet, with a dot when a filter is active.
   Replaces the 160px `<select>` at `index.jsx:355-358`.
2. **Summary line**, 13px: `{total} tests · {avg}% average`, with a 40px-tall inline-SVG
   sparkline of the last 10 `attempts_trend[].percentage` values beneath it. One line and one
   path. No cards, no library, no axes.
3. **Scheduled**, when any `pending` rows exist: a small section label and 64px rows with Start
   (`examAPI.start`) and a cancel affordance (`examAPI.deleteScheduled`). This is where
   "Upcoming Tests" belongs — it is a list of tests, on the Tests tab.
4. **Attempt list**, 72px rows:
   - 3px left rail tinted by score band (§6.2)
   - `exam_name`, 15px/600, single line, ellipsis
   - `submitted_at` relative · `total_questions`Q · `difficulty`, 13px muted
   - right: `percentage`% at 20px/700 in the band colour; `score`/`max_score` 12px muted beneath
   - whole row → `/results/{id}`
   **Cut:** the 36px exam emoji, the three badges, and the "View Results →" button
   (`index.jsx:368-386`).
5. **Paging:** 20 per page, appending when the scroll position passes 80% of the list, with a
   skeleton row at the tail while loading. The endpoint already pages; today the UI asks for 50
   and never pages (`index.jsx:344`).
6. Empty / error / offline: §7.2. Empty copy is `docs/onboarding-copy.md` §5.4.

### 4.3 Results — `/results/:id` (pushed)

**Data:** `examAPI.results(id)` → `{ attempt, analytics }`. The scored array is
`attempt.answers[]` with `questionId, userAnswer, isCorrect, answered, topic, section`; the
paper is `attempt.exam_data.sections[].questions[]`.

1. **Header:** back chevron, `attempt.exam_name` 15px centred, right a share icon → native
   share of score + exam + `user.referral_code` as text (`docs/app-scope-mobile.md` §2 item E).
   `ScreenGuard` is released outside `/exam` (`native.js:14-15`), so this is safe.
2. **Score block:**
   - `attempt.percentage`% at **44px/700 DM Sans** — not 88px, not Bebas. A number you can read
     at a glance does not need to be a quarter of the screen. (`index.jsx:471` is 88px today.)
   - grade label beside it, from the existing bands at `index.jsx:449`
   - a 8px stacked bar: `correct_count` / `wrong_count` / `skipped_count`, with a 13px legend
     line under it giving all three numbers
   - three 13px rows: Score `{Math.round(attempt.score)}/{attempt.max_score}` · Accuracy
     `{correct_count / answered_questions}` · Time `{Math.round(time_taken_seconds/60)}m`
   **Cut:** `analytics.national_avg` and `analytics.better_than_percent` (`index.jsx:473-474`).
   Fabricated below a data threshold the product has not reached
   (`backend/routes/exams.js:435-445`), on the screen most likely to be screenshotted and
   shared. `docs/app-scope-mobile.md` §1.5.
   **Cut:** the six-cell `grid-3` of stat cards (`:476-483`).
3. **Segmented control — three items, not four.** `Review | Topics | AI`.
   Four tabs at 360px is why `global.css:292` had to shrink `.tab` to 12px with
   `white-space: normal`. Overview folds into the score block; Sections folds into Topics.
   **Default tab is Review.** Today it is Overview (`index.jsx:407`). On a phone, the thing the
   student opened this screen for is the questions they got wrong.
4. **Review** — a filter chip row (All · Wrong · Skipped — two `.filter()` calls, large payoff),
   then one card per question:
   - header row: question number, `q.topic`, and the correct/wrong/skipped pill
   - question text 15px / line-height 1.65
   - options as 48px rows with the A–D chip; tinting unchanged from `index.jsx:563`
   - **solution collapsed by default**, behind a "Solution" disclosure. Today all 15 are
     expanded (`:569-572`), making review six screens of scrolling past things you got right.
   - **Fix while you are here:** `index.jsx:554` numbers questions `Q{si * 999 + qi + 1}`, so
     the first question of section 2 renders as **Q1000**. Use the flat index.
5. **Topics** — the section `BarChart` (recharts stays *here*; this is the one place it earns
   its weight), then weak and strong topic lists stacked, not `grid-2` (`:511-520`).
6. **AI** — logic unchanged (`examAPI.analyze`). `analysis.overall`, `predicted_rank`,
   `strengths[]`, `weaknesses[]`, `recommendations[]`, `study_plan`, restyled and stacked.
   The pre-generate empty state keeps its explicit "Generate" button — this is a paid AI call
   and it must stay a deliberate tap (`docs/app-scope-mobile.md` §5.8).
7. Loading: a skeleton of the score block, not a centred spinner (`index.jsx:444`).

### 4.4 Learn — `/learn/notes` and `/learn/tutor`

A segmented control pinned under the header. Switching modes navigates with `replace: true`, so
back from either mode goes to Home rather than ping-ponging between the two. The tab bar always
lands on `/learn/notes`; `/learn/tutor` is directly linkable, which `docs/onboarding-copy.md`
Screen 3 needs.

**Notes mode.** `studyAPI.notes({ limit: 20 })` → `notes[]` with `id, topic,
exam_category_id, created_at` (no `content` — `backend/routes/misc.js:349`).
- Header right: a 48px "+" opening the **new-notes sheet** — exam select pre-filled from
  `user.target_exams[0]`, topic input, and the existing `QUICK` topic chips
  (`index.jsx:749`) as a wrapped chip row. Replaces the permanently-open generate card at
  `index.jsx:778-798`, which is the first thing on the screen today and is a form.
- List: 64px rows, `topic` 15px/600, `EXAM_LABELS[exam_category_id]` · relative `created_at`
  13px muted. Tap → push `/learn/notes/:id` → `studyAPI.note(id)`.
- Cache each opened note's `content` to `localStorage` and serve it when the fetch fails
  (`docs/app-scope-mobile.md` §3.2). Notes are the best offline-study fit in the product.

**Note detail.** `content.title`, `content.summary`, then collapsible sections: Key Concepts
(`term` / `definition`), Formulas (mono, `--surface2`), Exam Tips, Practice.
**Change:** practice answers hide behind "Show answer". Today `A:` prints directly under `Q:`
(`index.jsx:844`), which makes every practice question useless.

**Tutor mode.** `tutorAPI.chat(messages)`.
- Full-height column: messages scroll, composer docked above the tab bar with
  `safe-area-inset-bottom`.
- Bubbles max-width 85%, 15px / 1.6. Assistant on `--surface2`, student on `--accent` with black
  text (as today, `:1046`). **One avatar per assistant run**, not per message (`:1045`).
- **Cut** the "● Online · Always online" badge and the "Powered by ParikshaPro AI" sub-line
  (`:1031-1032`). A status indicator for a system that has no status is a web dashboard tell.
- Persist `messages` to `localStorage` (`docs/app-scope-mobile.md` §2 item D) — Android kills
  backgrounded WebViews routinely and losing the thread is the default outcome today.
- Quick-question chips (`:1011`) stay, but as a horizontally scrolling row, shown only when
  `messages.length <= 1`.
- **Keyboard:** add `interactive-widget=resizes-content` to the viewport meta and keep the
  container on `100dvh`. That handles the Android IME on current WebViews without a new
  dependency. If a device regresses, `@capacitor/keyboard` is the fallback — flagging it now so
  it is not a surprise.

### 4.5 Profile — `/profile`

**Data:** `userAPI.profile()` → `{ badges }`, `userAPI.referrals()` → `{ referrals, total,
completed }`, `useAuth().user`.

1. **Identity block:** 56px avatar initial, `user.name` 17px/600, `user.email` 13px muted,
   `user.plan_type` as a pill. **Cut** the streak badge (`index.jsx:1104`).
2. **Three stat rows**, not cards: Tests taken `user.total_tests` · Tests left
   `user.tests_remaining` · Referrals `referrals.completed`.
3. **Referral block:** `user.referral_code` in mono at 20px, a **Share** button (native share
   sheet) as primary and Copy as secondary. Today only Copy exists (`:1136`). This is the only
   zero-rupee acquisition loop in the product; it deserves the native sheet. Explainer line
   13px — copy slot, `cmo`.
4. **Badges:** only when `badges.length > 0`, a horizontally scrolling row of 72px chips using
   the existing `BADGE_INFO` map (`:1090`).
5. **Settings list** — grouped 56px rows with chevrons, the single most recognisable native
   pattern there is:
   - Edit profile → sheet (name, target exams)
   - Notifications → `/notifications`
   - Your plan → static line pointing at parikshapro.in. **No pricing UI**
     (`docs/app-scope-mobile.md` §1.2, §5.3)
   - Community → `/forum`
   - About — app version string. Pairs with the version-check hygiene item in
     `docs/app-scope-mobile.md` §2.
   - **Log out**, `--red` label, last, with a confirm.
6. **Admin rows**, only when `user.role` is admin/superadmin: "Push status" and "Send test
   push".
   ⚠️ **`adminAPI.pushStatus` and `pushTest` do not exist on this branch.** The scope doc cites
   `api/index.js:161-162`; this branch's `api/index.js` ends at line 159 with
   `updateForumPost`. Those helpers live on `feat/push-diagnostics`. `dev-frontend`: either that
   branch lands first, or drop these two rows. Do not stub them.

### 4.6 Notifications — `/notifications` (pushed)

`userAPI.notifications()`, `markRead`, `markAllRead`, `notificationDestination` (`config.js:15`).
Logic unchanged. Restyle: 72px rows, not cards; unread = `--surface2` background plus a 6px
accent dot, not a full accent border at 70% opacity (`index.jsx:1441`); relative timestamps;
`lucide` icons replacing the emoji map at `:1430`. "Mark all read" moves into the header as a
text button. Empty-state copy: `docs/onboarding-copy.md` §5.6.

### 4.7 Forum — `/forum`, `/forum/:id` (pushed)

Restyle plus two changes: split the detail into a real route (§3.2), and **add the empty state
that does not exist** — `index.jsx:982-996` goes straight from spinner to `posts.map`, so zero
posts renders a blank screen with a filter bar on it. Copy: `docs/onboarding-copy.md` §5.5.
The exam filter row (`:976-980`) becomes a horizontally scrolling chip row. Not a tab until
there are 50 posts (`docs/app-scope-mobile.md` §1).

### 4.8 Auth and Welcome

Not redesigned. `Auth.jsx` inherits the new tokens, gets `safe-area-inset-top/bottom` padding,
48px inputs and 56px primary buttons, and nothing else. `/welcome` is built from
`docs/onboarding-copy.md` §3 with the same wrapper shape as `/exam` — full screen, no shell —
plus the push-permission beat from `docs/app-scope-mobile.md` §4.1 and the swallowed back
button from §4.2.

---

## 5. Sheets

### 5.1 The New-test sheet

The most-used interaction in the app, replacing all of `/schedule` (`index.jsx:173-334`).

Height: content, capped at 70vh. Contents, top to bottom:

1. 4×36px drag handle, centred.
2. Title 17px/600 — copy slot, `cmo`, ≤20 chars.
3. **Exam** — a wrapped chip row from `examAPI.categories()`, pre-selected to
   `user.target_exams[0]`. Chips, not a `<select>`. 11 options, 2 chips per row, ~6 rows; it
   scrolls and it is fine.
4. **Difficulty** — a 4-segment control: Easy · Medium · Hard · AI-Based.
5. One 13px summary line: `{TEST_MODE_CAP} questions · {exam.duration_minutes} min ·
   +{marking.correct}/−{|marking.wrong|}`.
   **Cut:** the question-count `<select>` (`index.jsx:285-289`) — three options, two
   permanently disabled, because the backend overwrites the choice with 15
   (`exams.js:109`). A picker that cannot pick is worse than a sentence.
   **Cut:** the language select (`MULTI_LANGUAGE` is `false`, `config.js:8`).
   **Cut:** the sub-line "AI generates a unique paper every time • Never repeats"
   (`index.jsx:245`) — false, the cache key excludes the user id
   (`backend/routes/ai.js:147-157`). Replacement in `docs/onboarding-copy.md` §5.7.
6. **Start now** — 56px, full-width, `--accent`, calling `examAPI.schedule` then
   `examAPI.start` exactly as `handleStart` does (`:195-218`).
7. **Schedule for later** — a text button that reveals a datetime input and swaps the primary
   button to `handleSchedule` (`:220-233`). Secondary, but kept: it is the only feature in the
   product that creates a reason to open the app tomorrow.

**Error mapping, fix it while moving it** (`docs/app-scope-mobile.md` §1.3): `index.jsx:213`
maps **403** to "No tests remaining. Please buy a plan to continue." 403 is the `test_mode` gate
(`exams.js:168`); **402** is out of credits (`exams.js:169`). Today the one error every new
account is guaranteed to hit tells them to pay a payment system that returns 503.

**Generating state.** Generation takes ~25s and can reach 120s (`api/index.js:8`). The sheet
stays open and becomes a progress state — do not navigate to a full-screen spinner page as
`index.jsx:235-241` does, because that screen has no cancel and no explanation of the wait.
Show the exam name, an indeterminate bar, and an honest "this takes about 30 seconds" line.
Copy slot, `cmo`.

### 5.2 The sheet primitive

One component, `shell/Sheet.jsx`. Everything else uses it.

- Backdrop `rgba(0,0,0,0.6)`, fades 160ms; tap to dismiss.
- Panel: `--surface2`, top radius 20px, `padding-bottom: calc(16px + env(safe-area-inset-bottom))`.
- Enter: `translateY(100%) → 0`, 220ms `cubic-bezier(.2,.8,.2,1)`. Exit: reverse at 180ms.
- **Drag to dismiss**, via pointer events: panel follows the finger downward (never upward),
  dismisses past 25% of its height or on a downward flick over 0.5px/ms, springs back otherwise.
  ~80 lines, no library. Worth it once, because every sheet inherits it.
- Registers a `pp-android-back` handler while open (§3.3).
- Locks background scroll; restores scroll position on close.
- `role="dialog"`, `aria-modal`, focus trapped, focus restored to the opener.

---

## 6. Design tokens

Extending `frontend/src/styles/global.css:3-19`, not forking it. Changed and new values only;
anything not listed stays as it is.

### 6.1 Colour

```css
:root {
  /* Surfaces — unchanged, they were already right */
  --bg:         #0a0a0f;   /* page */
  --surface:    #12121a;   /* cards, header, tab bar */
  --surface2:   #1a1a26;   /* sheets, inputs, raised rows */
  --surface3:   #22222f;   /* NEW — pressed state */
  --border:     #2a2a3d;

  /* Text */
  --text:       #e8e8f0;
  --muted:      #9a9ac0;   /* CHANGED from #7070a0 */
  --muted-dim:  #7070a0;   /* the old value, decoration only — never text */

  /* Accent — unchanged */
  --accent:     #f7b731;
  --accent-ink: #0a0a0f;   /* NEW — text on accent fills */
  --accent2:    #ff6b35;
  --accent-wash: rgba(247,183,49,0.10);  /* NEW — selected rows */

  /* Semantic */
  --green:      #00d4aa;
  --red:        #ff4757;
  --amber:      #ff9f1a;   /* NEW — replaces the hardcoded #ff8c00 at 5 call sites */
  --purple:     #a855f7;
}
```

**`--muted` is the one colour change and it matters more than all the layout work.**
`#7070a0` on `--surface` is **4.06:1**, below AA, and it is the colour of every date, topic,
label and caption in the product at 11–13px. `#9a9ac0` on `--surface` is **6.98:1** and on
`--bg` is **7.45:1**. The old value survives as `--muted-dim` for chart gridlines, dividers and
disabled glyphs — never for text a student needs to read.

For reference, the accent and semantic colours were checked and are fine on `--surface`:
`--accent` 10.6:1, `--green` 9.9:1, `--red` 5.7:1.

**Delete `[data-theme="light"]` (`global.css:21-28`) and the theme toggle
(`Sidebar.jsx:113-115`, `App.jsx:37-45`) from the native build.** Dark is the only theme. The
light palette has never been contrast-checked; I would delete it from the web build too, but
that is the founder's call, not mine.

### 6.2 Score bands

Five call sites hardcode the same three thresholds with the same three colours
(`index.jsx:82`, `:161`, `:382`, `:506`, `:530`). One token set, one helper:

```css
--band-good: var(--green);   /* ≥ 60 */
--band-mid:  var(--amber);   /* ≥ 40 */
--band-low:  var(--red);     /* < 40 */
```

### 6.3 Spacing

A 4px base. `--sp-1: 4px` · `--sp-2: 8px` · `--sp-3: 12px` · `--sp-4: 16px` · `--sp-5: 20px` ·
`--sp-6: 24px` · `--sp-8: 32px`.

- **Screen gutter: 16px.** (`global.css:283` is already 16 on mobile — correct, keep.)
- **Card padding: 16px**, down from 24 (`global.css:76`). At 24px on a 360px screen, 48px of
  the width is padding before you count the gutter.
- Gap between stacked cards/rows: 12px. Between sections: 24px.
- Content bottom padding: `calc(56px + 16px + env(safe-area-inset-bottom))` so nothing hides
  behind the tab bar.

### 6.4 Radii

`--r-sm: 8px` (chips, pills, bars) · `--r-md: 10px` (buttons, inputs) · `--r-lg: 14px` (cards)
· `--r-sheet: 20px` (sheet top corners) · `--r-full: 999px`.

Today everything is 12px (`global.css:17`) or 8px, which is why nothing reads as layered.

### 6.5 Type — and the justification the brief asked for

Font stays DM Sans. **Bebas Neue is removed from the app** (it stays on `/welcome` and the
splash if `cmo` wants a wordmark). It is a condensed display face used at 88px, 48px, 40px, 36px
and 32px across nine screens; it is the typographic source of the "giant numbers on a dashboard"
read, and it has no weight range to build hierarchy with.

```css
--t-display: 28px/1.15 700;   /* ONE per screen, at most. Results score uses 44px. */
--t-title:   17px/1.3  700;   /* screen header, card titles */
--t-body:    15px/1.55 400;   /* ← BODY TEXT */
--t-body-sb: 15px/1.55 600;   /* list row primary line */
--t-sub:     13px/1.45 400;   /* secondary line, metadata */
--t-caption: 12px/1.35 500;   /* timestamps, tab labels, pills. FLOOR. */
--t-mono:    15px JetBrains Mono;  /* timer, referral code, formulas */
```

**Body text is 15px, and that is a normal reading size, not an inflated one.** Android's
default body style (`textAppearanceBodyLarge`) is 16sp; WhatsApp, Gmail and Chrome all render
message and article body at 15–16px CSS pixels. 15px DM Sans at line-height 1.55 on a 360dp
screen gives roughly 42 characters per line at the 16px gutter — inside the 45–75 range that is
comfortable for continuous reading, and above it for the short lines that make up most of these
screens.

The direction of travel matters more than the number: **the display sizes come down by half
and the reading sizes go up by two to four pixels.** 88px → 44px. 40px → 28px. 13px → 15px.
11px → 12px, and 12px is a floor that only timestamps, tab labels and pills are allowed to use.
Nothing on any screen gets bigger except the text people actually read. Hierarchy comes from
weight (400/600/700), colour (`--text` / `--muted`) and the 24px gaps between sections — which
is what rule 3 of my brief asks for and what the current design has no way to do, because
`.text-sm` and `.text-xs` are the only two steps below body and both of them are below body.

Exam question text stays at **16px / 1.7** (`ExamRoom.jsx:317`). It is the longest continuous
reading in the product and it was already right.

### 6.6 Touch targets and motion

- **Minimum 44×44px** for any tappable element. **48px** for tab-bar items, header icon
  buttons and settings rows. **56px** for the primary action on a screen.
- List rows are 64–72px tall, which exceeds the minimum comfortably and gives the two-line
  layout room.
- Exam palette buttons: 44px (`global.css:311-312` is at 40 today — close, bump it).
- 8px minimum between adjacent targets.

```css
--ease:      cubic-bezier(.2,.8,.2,1);
--dur-press: 80ms;
--dur-fade:  160ms;
--dur-sheet: 220ms;
```

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; }
}
```

The only animations in the app: sheet enter/exit, press feedback, a 120ms route-change fade,
the skeleton shimmer, the exam timer's `danger` blink (`global.css:189` — keep it, it is
information, and it is now reduced-motion-gated), and one 400ms check-mark draw on submit
(§8.1). Nothing else moves.

---

## 7. States — every list, every screen

### 7.1 Principles

1. **Skeletons, not spinners.** Six `loading-center` spinners exist today (`index.jsx:349`,
   `:444`, `:589`, `:800`, `:982`, plus `App.jsx:18`). Every one of these screens has a known
   layout, so render it in `--surface2` with a 1.2s shimmer. Keep a spinner only where the wait
   is genuinely indeterminate and long: exam generation and AI analysis.
2. **Every failure gets a retry.** Today only the exam-category list has one
   (`index.jsx:255`).
3. **Never render a zero you did not receive.** Six call sites swallow errors into a silent
   empty render: `index.jsx:59`, `:60`, `:344`, `:751`, `:1078`, `:1079`. An offline student is
   currently shown "0 tests taken, 0% average" as though it were a fact. That is worse than an
   error.
4. **Offline is a distinct state, not an error.** Pick the message with `navigator.onLine`, but
   trigger on the failure — `navigator.onLine` reports a captive portal as online.
5. **Empty-state copy comes from `cmo`.** `docs/onboarding-copy.md` §5 already has five of them.

### 7.2 The table

| List | Loading | Empty | Error | Offline |
|---|---|---|---|---|
| **Home** | Skeleton: start card + 1 result row | First-run Home (§4.1) | Header + start card still render; a 44px "Couldn't load your activity · Retry" row replaces the rest | Cached `pp_dashboard_cache` payload + a 32px strip "Offline — last updated {relative}". Never zeros |
| Home → next scheduled | part of the above | Section absent entirely | folded into the Home error row | from cache |
| **Tests** | 5 skeleton rows | `onboarding-copy.md` §5.4 + start-test button | Full-screen: icon, line, Retry | Same as error, offline wording. Cached list if one exists |
| Tests → paging | tail skeleton row | — | "Couldn't load more · Retry" tail row; the loaded rows stay | ditto |
| **Results** | Skeleton score block | n/a (an attempt always has data) | Full-screen + Retry; back works | Attempt payloads are cacheable (`docs/app-scope-mobile.md` §3.2) — render cached, strip at top |
| Results → Review | with the above | "Nothing wrong — all correct" when the Wrong filter is empty | — | — |
| Results → AI | spinner + honest wait line | the explicit Generate card (keep) | toast + the Generate card returns, retryable | Disable Generate, explain it needs a connection |
| **Learn / Notes** | 4 skeleton rows | Slot — `cmo`. Must point at the new-notes sheet | Inline row + Retry | Locally cached notes still listed and openable; a strip says so |
| Note detail | Skeleton paragraphs | n/a | Full-screen + Retry | Served from cache silently if present; otherwise offline state |
| **Tutor** | typing indicator (keep, `:1051-1058`) | greeting message (keep) | The failure already appends an assistant message (`:1023`) — keep, but add a Retry affordance on that message | "You're offline — the tutor needs a connection", composer disabled |
| **Notifications** | 4 skeleton rows | `onboarding-copy.md` §5.6 | Inline + Retry | Last-fetched list + strip |
| **Forum list** | 3 skeleton cards | `onboarding-copy.md` §5.5 — **this is the one that does not exist today** | Inline + Retry | Offline state; no read-cache (zero value at zero posts) |
| **Forum post** | Skeleton | no replies → a line + the reply box | Inline + Retry | Offline state |
| **New-test sheet → exams** | 6 skeleton chips | "No exams available" + Retry (keep `:252-256`) | keep the existing retry (`:255`) | Offline state; Start disabled |

### 7.3 Two error cases worth naming

**Exam generation fails inside the sheet.** Map 403 → the test-mode message, 402 → out of
credits, anything else → retry. See §5.1.

**Submit fails offline.** Today the student is stranded on a 0:00 exam screen with a red toast
and no exit (`ExamRoom.jsx:198-200`, and the comment at `:189-191` says so outright). The fix is
`docs/app-scope-mobile.md` §3.1 and is out of scope here; what *this* doc owns is the slot it
lands in — the Home pending-submit chip (§4.1 item 3) and the "Saved on your phone" wording
being a success state, visually, not a warning.

---

## 8. What makes it feel native

### 8.1 Worth it

**Press states, and deleting hover. Do this first.** Replace all eleven `:hover` rules with
`:active`: `transform: scale(0.98)` plus `background: var(--surface3)`, 80ms. Wrap any
remaining hover rule in `@media (hover: hover)` so it never fires on a touchscreen. Add
`-webkit-tap-highlight-color: transparent` and `touch-action: manipulation` globally. This is
the highest felt-change-per-line change in this entire document, it touches no JSX, and it fixes
the exam-option latching bug in §1.5 as a side effect.

**Safe-area insets.** Partly done (`global.css:245`, `:262`, `:282`). Needs: tab bar
`padding-bottom`, sheets `padding-bottom`, sticky headers `padding-top`, and
`scroll-padding-bottom` on scroll containers.

**Skeletons.** §7.1. One `Skeleton.jsx` primitive, ~30 lines.

**`overscroll-behavior-y: contain`** on every scroll container, so a list bounce does not drag
the WebView or trigger the system back gesture.

**Draggable sheets.** §5.2. ~80 lines, once, inherited by five sheets.

**Haptics.** `@capacitor/haptics` — a **new dependency**, ~15KB, no-ops off native. Four call
sites: `Impact.Light` on exam option select and tab press, `Impact.Medium` on sheet dismiss,
`Notification.Success` on exam submit. Per line of code this is the strongest "this is an app"
signal that exists. Wrap it in `haptics.js` with the same try/catch-and-shrug pattern
`native.js` already uses for an older APK without the plugin.

**Refetch on app resume.** `App.addListener('appStateChange', ({ isActive }) => ...)` in
`native.js`, ~8 lines, refetching the active tab's data. Also the right hook for retrying a
queued submit when §3.1 ships.

**A 400ms check-mark draw on submit**, before navigating to results. The only
nearly-decorative motion I am keeping, because it marks the most consequential moment in the
product and because "did that actually go through?" is the question the current red-toast
failure path leaves behind.

### 8.2 Not worth it

**Pull-to-refresh.** The one everybody assumes is mandatory. In a WebView it fights the scroll
container, needs `overscroll-behavior` tuned in the opposite direction to what §8.1 wants, and
conflicts with the Android system back gesture at the screen edges. The two lists that would
use it change at most once per test taken. **Refetch-on-resume (§8.1) delivers the same benefit
for 8 lines and no gesture conflicts.** Build PTR if a student asks for it.

**Page transition animations.** Slide-in-on-push with React Router 7 means a transition library
or hand-rolled route holding, and it is the first thing to break when a route changes. A 120ms
opacity fade on route change is enough and costs one CSS rule.

**A native bottom-sheet plugin.** CSS transforms plus pointer events are sufficient and have no
plugin-version risk.

**Shared-element transitions, parallax headers, custom scroll physics, a splash animation.**
No. Each is days of work and none changes whether a student finishes a test.

**`@capacitor/keyboard`.** Not yet — try the viewport meta first (§4.4).

**A light theme.** Explicitly out (brief rule 2). Delete the toggle.

### 8.3 Already done, do not redo

Status-bar style and colour, splash hide (`native.js:149-159`); `ScreenGuard` during exams
(`:16-23`); push registration and the deep-link guard that refuses to yank a candidate out of a
live exam (`:92`); the back-button exam guard (`:139-147`). The one piece of hygiene to fold in
while the shell is rebuilt: **drop the 2-minute notification poll on native**
(`Sidebar.jsx:42`) — `Sidebar` does not exist on native anyway, push already delivers every
notification type, and Home's bell binds to `dashboard.unread_notifications` plus the resume
refetch (`docs/app-scope-mobile.md` §2 item F).

---

## 9. The exam player — restyle only

`docs/app-scope-mobile.md` §5.1 is right and I am not arguing with it. The comments in
`ExamRoom.jsx` document five already-fixed bugs and a rewrite reopens all of them in the one
screen where a bug costs a student a paid attempt.

**A different set of rules applies here.** During a live test the only jobs are: read the
question, answer it, move, know the time, know what is left. No tab bar, no bell, no branding,
no nudges. Everything below serves one of those five jobs or it does not ship.

### 9.1 The one structural change — the palette becomes a sheet

`.exam-room` / `.exam-body` are `grid-template-columns: 1fr 240px` (`global.css:184-185`), which
below 768px collapses to one column and stacks the palette *below* the question
(`:303-307`). So jumping to question 9 means scrolling past four options and an action row
first, on a clock.

Change: delete the second grid column on compact. The palette's existing markup
(`ExamRoom.jsx:348-385` — legend, per-section grids, answered/remaining counts, submit button)
moves **verbatim** into a `Sheet`, opened by an answered-count chip in the header.

Constraints for `dev-frontend`, non-negotiable:
- The sheet is an **overlay**. The question must not unmount, and no `answers` / `marked` /
  `currentSection` / `currentQ` state may be reset by opening or closing it.
- `goTo(si, qi)` (`:251`) is reused as-is; selecting a question closes the sheet.
- While the sheet is open, hardware back closes **the sheet**, and the existing
  `android-back-during-exam` listener (`:158-162`) must still be the thing that runs when it is
  not open.
- Palette buttons go to 44px (`global.css:311-312` is 40 today).

### 9.2 Restyle, no logic

1. **Bottom action bar.** Prev · Mark · Next pinned above `safe-area-inset-bottom`, 48px
   targets, Next in `--accent`. Today they are inline below the options (`:333-344`), so on a
   long question the navigation is off-screen. Clear moves into the palette sheet — it is rare,
   and it is destructive.
2. **Header.** Four things on one row at 360px today (`:279-287`): title, answered count,
   violation badge, timer, submit. Becomes: timer in mono 20px on the left, the answered chip
   (which opens the palette) in the middle, a small red text Submit on the right. The exam
   title is not information a student needs mid-test — drop it or demote it to a 12px sub-line.
   The violations badge appears only when `tabSwitches > 0`, as today.
3. **Section tabs** (`:290-299`): horizontally scrollable, `scroll-snap-type: x proximity`,
   sticky, never wrapping. `global.css:191` uses `flex-wrap: wrap`, so three or four sections on
   360px wrap to two or three rows and eat the question area.
4. **Options**: 15px, min-height 52px, 10px radius, `:active` press. **Remove `.option:hover`**
   (`global.css:195`) — it latches after tap on Android and reads as a selection.
5. **Question card**: padding 24 → 16. Text stays 16px / 1.7 — already right.
6. **Timer**: mono 20px; `.warn` and `.danger` keep their colours; the `danger` blink
   (`global.css:189`) stays but inside the reduced-motion guard.
7. **Submit modal** (`:389-410`): keeps its shape and its three counts; the three
   Bebas 32px numbers become 24px/700 DM Sans, and the two buttons become 48px.

### 9.3 Must not change — anything in this list is a review blocker

| Lines | What |
|---|---|
| `:30-50` | The `session` initialiser and its localStorage-wins-over-router-state resume |
| `:59-60`, `:110-122` | The absolute-deadline clock |
| `:71-72` | The `latest` ref that stops auto-submit posting an empty answer set |
| `:126-129` | The per-change localStorage mirror |
| `:134-147` | Autosave, including the `pagehide` / `visibilitychange` saves |
| `:151-154` | `setExamScreenGuard` |
| `:158-162` | The `android-back-during-exam` listener |
| `:165-169` | `beforeunload` |
| `:173-204` | `handleSubmit`, in particular the 400-already-submitted and 404 branches at `:192-197` |
| `:206-217` | The no-exam-open fallback |

Restyling means touching JSX below `:276`, plus `global.css`. If a diff changes a line above
`:276` other than to move the palette JSX, it needs a reason in the PR.

---

## 10. What I am deliberately not changing

| Thing | Why |
|---|---|
| `ExamRoom`'s state logic | §9.3. Five documented bug fixes live in it, in the screen where a bug costs a paid attempt |
| Any backend route, field or response shape | Nothing in this document needs one. Everything binds to what `api/index.js` already returns |
| The dark palette's surfaces, and the accent | They were right. The problem was never the colours — it was `--muted` and the type scale |
| `Auth.jsx` flows | Register/OTP/reset work. They get tokens and safe-area padding, no redesign |
| recharts on Results | A section chart on a results screen earns its weight. It just has no business on Home |
| The web app's sidebar layout | `AppLayout` moves to `shell/` and is otherwise untouched. The web build keeps its drawer, its theme toggle and all 17 routes |
| Admin | Excluded from the native route table, unchanged on web (`docs/app-scope-mobile.md` §1.4) |
| `MULTI_LANGUAGE` | Stays `false`. Flipping it costs ~₹2.67 per paper and makes the ₹49 plan loss-making (`docs/unit-economics.md` §4.2); `docs/app-scope-mobile.md` §5.5 |
| Marking, scoring and grade-band logic | Display only |
| Landscape and tablet | Portrait, one breakpoint (`docs/app-scope-mobile.md` §5.6) |
| Any new AI entry point | The redesign moves AI access around, it does not multiply it (`docs/app-scope-mobile.md` §5.8). The Results AI button and the tutor stay exactly as many taps as they are |

---

## 11. Build order

Ranked by how much each step changes what a student feels. Each is a PR.

| # | Step | Felt change | Notes |
|---|---|---|---|
| **0a** | Land `docs/onboarding-copy.md` §5.7 string fixes | low, but blocking | Must precede 0b while the line numbers are valid (`docs/app-scope-mobile.md` §4.2) |
| **0b** | Split `pages/index.jsx` into one file per screen; `React.lazy` every route | **none — zero visual change** | Pure mechanical move. Reviewable in ten minutes. Everything else depends on it |
| **1** | **Tokens + press states + hover removal + tap highlight** (§6, §8.1) | **highest per line in this doc** | One CSS PR. Nothing moves; everything feels different. Includes the `--muted` contrast fix, which is the most important single change here |
| **2** | **Mobile shell**: `MobileShell`, `TabBar`, the back-button arbiter, platform route split (§2, §3) | **highest structurally** | This is what kills "admin panel". Drawer gone, four tabs, back behaves |
| **3** | `Sheet.jsx` + the **New-test sheet** (§5) | high | `/schedule` dies. Fix the 403/402 mapping here |
| **4** | **Home** rebuild (§4.1) | high | Resume card is new and is the best thing on it. Stat grid and the line chart come out |
| **5** | **Exam player** restyle + palette sheet (§9) | high, and highest-stakes | After the sheet primitive is proven on Home. `reviewer-logic` must check §9.3 |
| **6** | **Tests** tab + **Results** rebuild (§4.2, §4.3) | medium-high | Includes the Q1000 numbering bug and collapsed solutions |
| **7** | **Learn** tab: notes sheet, note detail, tutor chat + localStorage persistence (§4.4) | medium | |
| **8** | **Profile**: settings list, native share, admin push rows if that branch landed (§4.5) | medium | |
| **9** | **States pass**: skeletons, empty states, retry on every list, Home + notes offline cache (§7) | **medium-high — not polish** | This is what separates "redesigned" from "finished". Empty states are where the product currently looks most unfinished |
| **10** | **Polish**: haptics, submit check-mark, refetch-on-resume, 120ms route fade | low, but cheap | Flagged as polish. Ship it or don't |

**Steps 1 and 2 alone answer the founder's complaint.** If the week runs out after step 5,
what exists is already an app rather than a website in a shell. Step 9 is the one people will
be tempted to call polish and skip; it is not polish, and skipping it is how the app ships
looking like a prototype again.

---

## 12. Open questions

1. **`adminAPI.pushStatus` / `pushTest` (§4.5)** — do not exist on this branch. Does
   `feat/push-diagnostics` land before step 8, or do those two rows get dropped?
2. **`@capacitor/haptics`** is a new dependency (§8.1). Confirm with `dev-frontend` /
   `devops-deploy` that adding a Capacitor plugin to the APK build is a non-event. If it is not,
   drop haptics; nothing else depends on them.
3. **Does the light theme get deleted from the web build too**, or only from native? My
   recommendation is both; the call is the founder's.
4. **`cmo` owes copy slots** for: the Home greeting (≤24 chars), the resume card, the start-test
   card and its zero-credits variant, the new-test sheet title and its generating state, the
   referral explainer, the Learn/Notes empty state, and the offline strip. Everything else is
   already written in `docs/onboarding-copy.md` §5.
5. **`qa-functional`**: every state in §7.2 is a row to check, and §9.3 is the regression list
   for the exam screen. The whole mobile layout is testable in a desktop browser at 360px —
   that is deliberate (§2.4) and should be the first pass, before any APK.
