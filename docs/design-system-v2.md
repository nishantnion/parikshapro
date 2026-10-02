# ParikshaPro — approved mobile design (v2)

The founder approved a 13-screen mockup set. This file is the written record of it, because
the image itself is not in the repo. **It is the source of truth for the rebuild.** Tokens live
in `frontend/src/styles/tokens.css`.

## The visual idea

A **calm blue-and-white reading surface** for everything a student browses, and a **dark focus
surface** for the three moments the app should take over: the splash, the ~30s while a paper is
being generated, and the result reveal. The contrast between those two surfaces is the identity.
There is no third mode and no theme toggle.

White cards, 1px `--line` borders, soft low shadows, generous whitespace. Blue is reserved for
*the thing to press* and *the thing that is selected* — never decoration.

## Global chrome

- **Status bar area**: respect `env(safe-area-inset-top)`.
- **Screen header**: 52px. Either a back chevron + title (pushed screens), or a title + one
  action (tab roots). Never a hamburger.
- **Bottom tab bar**: 58px + `env(safe-area-inset-bottom)`, white, 1px top border, four items.
  Icon 22px over an 11px/600 label. Active = `--blue`, inactive = `--ink-3`.

| Tab | Route | Icon (lucide) |
|---|---|---|
| Home | `/dashboard` | `house` |
| Tests | `/my-tests` | `file-text` |
| Analysis | `/analysis` | `bar-chart-3` |
| Me | `/profile` | `user` |

Tab bar is **absent** on: `/exam`, splash, onboarding, auth screens, and the generating screen.

---

## 1. Splash — dark

Full `--dark`. Centred: a rounded-square blue tile with a white "P" glyph, the wordmark
**Pariksha**(semibold, `--dark-ink`) + **Pro**(`--blue`), 30px. Under it, two lines of
`--dark-ink-2` 13px: "AI Generated Mock Tests" / "for Your Dream Exam". Pinned near the bottom,
13px `--dark-ink-2`: a one-line promise ("Better Practice. Higher Chances.").

No spinner. It shows for as long as the app takes to boot and no longer.

## 2. Home — light, tab root

1. **Header**: "Good evening," 13px `--ink-3` over the first name, 22px/700 `--ink`. Right: a
   44px bell button with a `--blue` dot when `unread_notifications > 0`.
2. A thin row under it: current target exam + subject as a tappable chip with a chevron.
3. One line of encouragement, 13px: "Keep going. One test at a time."
4. **Continue Test card** — *only when a test is in progress.* Dark (`--dark`), 16px radius,
   white text. Title "Continue Test", then subject · difficulty, then "18 questions · 27 min
   left", and a white-on-blue **Resume →** pill bottom-right. This is the most important
   element on the screen when it exists.
5. **Your preparation** card: "This week" with two stats side by side — *Tests completed* (big)
   and *Accuracy* (big) — then a thin progress bar with "4 / 6 tests" beneath it.
6. **Recent performance** card: one row per subject. A 28px circular subject badge (letter,
   subject colour), subject name, the percentage right-aligned, and a small delta chip
   (`↑ 6%` green / `↓ 2%` red).
7. **+ Generate New Test** — full-width blue button, 48px, bottom of the scroll.

## 3. Create a test — light, pushed

Header: back chevron + "Create a test".
- **Exam** — a single tappable row-card: round badge, exam name, sub-line, chevron. Opens a
  picker.
- **Choose subject** — horizontal pill row (Physics / Chemistry / Maths). Selected = blue fill,
  white text; others = white with `--line` border.
- **Difficulty** — radio pills: Easy / Moderate / Hard.
- **Number of questions** — radio pills: 20 / 30 / 40 / 50.
- **Info panel**, `--blue-soft` fill, 12px radius: an ℹ️ glyph, "AI-generated", then "Fresh
  questions based on your selected exam & difficulty." and "Estimated generation: ~30 sec".
- **Generate Test →** full-width blue, 48px, pinned at the bottom.

## 4. Generating — dark, no chrome

Full `--dark`. Centred title "Creating your test", a large ring that animates, then the
sub-line "Building a fresh paper".

Below it a **checklist that advances**, left-aligned, five items:
`Exam pattern selected` · `Difficulty calibrated` · `Generating questions` ·
`Checking question quality` · `Preparing answer key`.
Completed items get a filled green check; the active one gets a blue ring; pending ones a hollow
grey circle.

Under that, 12px `--dark-ink-2`, centred: "This usually takes about 30 seconds."
At the bottom, a `--dark-2` panel: "You can leave this screen. We'll notify you when it's ready."

**This screen is why the wait stops feeling broken.** The checklist must reflect real progress
where the API allows it, and must never claim a step finished that has not.

## 5. Test instructions — light, pushed

Header: back + "Test Instructions". A card with the exam name and subject, then two icon rows:
"20 Questions", "30 Minutes".

**Marking scheme** as three equal tiles: `+4 Correct` (green tint), `−1 Incorrect` (red tint),
`0 Unattempted` (grey). Values come from the paper, not hardcoded.

**Before you start** — three check rows: "Questions cannot be changed after submission",
"Timer starts immediately", "Your answers are saved automatically".

**Start Test** — full-width blue, pinned.

## 6. Question — light, no tab bar

Header: back chevron, "Question 7 of 20" centred, and a **timer pill** right-aligned — amber
tint, mono digits `23:42`. The timer is always visible.

Body: a `Q7` label, the question text at 15px/1.5, then any figure, then four option rows. Each
option is a full-width white card, 1px border, 48px min height, with a circled letter A–D on the
left. Selected = blue border + `--blue-soft` fill.

Footer: **Mark for review** (outline, bookmark icon) on the left, **Next →** (blue) on the right.

Design for the long case: comprehension passages and 2–3 line options must not break this.

## 7. Question palette — bottom sheet

Opens from the header. Title "Questions" + close ✕. A legend row: Answered (green dot),
Unanswered (hollow), Marked (blue flag). Then a 5-column grid of 44px number tiles:
answered = blue fill/white text, current = blue ring, marked = flag glyph, untouched = grey.
A full-width **Close** button at the bottom.

## 8. Submit confirmation — centred modal, light

A circled `!` in amber. "Submit test?" 17px/700. Then "You still have:" and two rows —
"3 unanswered" (hollow circle) and "2 marked for review" (flag). Then "Are you sure you want to
submit?". **Submit test** (blue, full width), **Continue test** (outline, full width).

Stays a modal, not a sheet. A sheet is something you flick away; this should feel like a stop.

## 9. Test complete — dark

Full `--dark`. A small celebration glyph, "Test complete" 20px/700, exam · subject beneath.

A **score ring**: a thick circular progress arc in blue over a dark track, with `68`/`100` at
30px inside it and "72% Accuracy" under.

Directly beneath, a muted pill: **"Rank estimate unavailable"** — the product has no peer data
and must say so rather than invent a rank.

Then three tiles: `14 Correct` (green) · `4 Incorrect` (red) · `2 Unanswered` (grey).
A row: "Time taken — 26m".

**Your performance** — one bar per subject with its percentage.
**Strong areas** — green bullets. **Needs work** — red bullets. Both from real topic data only;
omit the section if there is none.

Buttons: **View AI Analysis →** (blue) and **Retake similar test** (outline).

## 10. AI analysis — light, pushed

Header: back + "Your AI analysis".

1. **What went wrong** — `--blue-soft` panel: a short paragraph naming the dominant error type
   ("You lost 16 marks mainly because of conceptual mistakes, not calculation errors.") and a
   second line of specifics.
2. **Question breakdown** — per question: a `Q4` chip plus an ✕ Incorrect tag, "Your answer"
   and "Correct answer", then a **Why:** block with the explanation.
3. **Pattern detected** — amber panel: a repeated-weakness callout across recent tests.
4. **Recommended next step** — blue panel: what to revise, then a concrete follow-up ("10
   targeted questions, Moderate").
5. **Practice this weakness →** — full-width blue.

## 11. Tests — light, tab root

Header: "Tests" 22px/700 + a **+ Create Test** blue pill.
Filter row: All / Physics / Chemistry / Maths pills.
"Recent" label, then rows: circular subject badge, "Today · Physics · Moderate" and
"20 questions · 72%" beneath, chevron right. Whole row tappable.

## 12. Analysis — light, tab root

Header "Performance".
- **Overall accuracy** card: `72%` at 30px with a ring on the right.
- **By subject**: a labelled progress bar per subject with the percentage.
- **Last 7 tests**: a small line chart, y-axis 40–100, x-axis dates.
- **Weak areas**: a numbered list with percentages.

## 13. Me — light, tab root

A dark header block: avatar circle, name 17px/600, "JEE Main · Target: 2027", a settings glyph
top-right.
**My preparation** card: three stats across — Tests completed · Questions attempted · Accuracy.
Then a settings list, each a 48px row with a leading icon and a chevron: Exam settings,
Notifications, Download settings, Account, Help.

---

## Rules that apply everywhere

1. **Never show a number the backend cannot produce.** No rank, no percentile, no peer
   comparison, no streak. Where the mockup shows one (the rank estimate), it shows it as
   *unavailable* — copy that behaviour rather than inventing data.
2. **Every list needs four states**: loading (skeletons, not spinners), empty, error with a
   retry, and offline. The empty states are where the app currently looks most unfinished.
3. **Touch targets ≥ 44px.** `:active` press states on everything tappable; no `:hover`-only
   affordances.
4. **Body text stays 15px.** Hierarchy comes from weight, colour and spacing.
5. **lucide-react for icons, never emoji.**
6. Plain CSS with the tokens in `tokens.css`. No Tailwind, no component library.
