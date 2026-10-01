# Design prompt — ParikshaPro Android app

Paste everything below the line into whichever AI you want (v0, Lovable, Figma AI, Claude,
ChatGPT). It is written to be self-contained: real data fields, real constraints, and the
things that have already been tried and did not land.

---

I need you to design the UI for an Android app. Give me screen designs — layout, hierarchy,
spacing, colour, states. Be opinionated. Do not hedge or give me three options for everything.

## The product

**ParikshaPro** — AI-generated mock tests for Indian competitive exams: JEE, NEET, UPSC, SSC,
IBPS, GATE, CAT, CUET, NDA, RRB.

A student picks an exam and a difficulty, the server generates a fresh paper with AI in about
30 seconds, they sit the test against a timer, and they get a scored result with an AI analysis
of what they got wrong.

**Who uses it:** 17–24 year olds preparing for exams where a single rank decides the next five
years of their life. Most are on a mid-range Android — 6 inch screen, 360dp wide, often a
cracked screen protector. They study on buses, in coaching-centre corridors, late at night, and
in bright daylight. Data is metered. This is not a US productivity-app audience and it should
not look like one.

**The emotional register matters.** This is a high-stakes, slightly anxious product. It should
feel calm, serious and fast — like a tool that respects their time — not playful, not
gamified-cute, not corporate-SaaS.

## The problem I am trying to fix

The app was built as a web app first and then wrapped in Capacitor. It still reads like a web
admin panel: a hamburger drawer, dense dashboard grids, hover-based interactions, tables, and
large condensed display numbers everywhere. It looks like something you administer, not
something you use on a phone.

**What has already been tried and did not land:**
- Replacing the drawer with a bottom tab bar
- Removing the condensed display font and shrinking the big numbers
- Fixing the muted text colour for contrast
- Rebuilding the home screen as a short list of actions instead of a stat dashboard

Those were all correct mechanically, and the result is still flat and characterless. **It solved
the "too much like a dashboard" problem without replacing it with any point of view.** That is
what I want from you: an actual visual identity for this app, not just a tidier layout.

## Hard constraints — do not negotiate these

1. **Dark theme only.** No light theme, no toggle. The whole audience uses it at night. Build
   contrast and depth within dark.
2. **Do not solve mobile by making the fonts huge.** I have seen that and I hate it. Body text
   should be a normal reading size (around 15px). Density on a phone comes from fewer things per
   screen, not from bigger things. Hierarchy should come from weight, colour, spacing and
   structure.
3. **360dp design width.** Every touch target at least 44px. Respect the Android status bar and
   gesture-bar safe areas.
4. **Must work on a cheap phone in bright sunlight.** Every piece of text a user has to read
   must clear WCAG AA contrast. Say the ratio for each text colour you propose.
5. **No decorative illustration that needs an artist.** I am a solo founder. If a screen needs
   an empty-state graphic, it has to be buildable from CSS, a Lucide icon, or type.
6. **Never show a number the app cannot actually produce.** Do not design a leaderboard, a rank,
   a percentile, a peer comparison, or a streak. The backend does not have them and I am not
   going to fake them.

## Technical reality — design within this

- **React 19, plain CSS** with CSS custom properties in one global stylesheet. **No Tailwind, no
  component library, no CSS-in-JS.** If you give me Tailwind classes I cannot use them.
- Icons: **lucide-react**, already installed. Use it instead of emoji.
- Fonts available: **DM Sans** and **JetBrains Mono** (for the timer and codes). I can add one
  more Google font if you make a case for it.
- Charts: recharts is available but expensive to load. Use it only where a chart genuinely beats
  a number.
- Capacitor WebView — so: CSS animations and transitions are fine, but anything heavy will
  stutter on a cheap phone. No parallax, no scroll-jacking.
- There is no haptics plugin installed yet; I can add one if you want press feedback.

## Current colour tokens — change them if you have a better idea, but say why

```
--bg:        #0a0a0f   page
--surface:   #12121a   cards
--surface2:  #1a1a26   inputs, raised rows
--border:    #2a2a3d
--text:      #e8e8f0
--muted:     #9a9ac0   secondary text (6.98:1 on surface)
--accent:    #f7b731   amber/gold — the brand colour
--green:     #00d4aa   correct
--red:       #ff4757   wrong
--purple:    #a855f7   marked for review
```

The amber accent is the one thing I want to keep — it is the brand. Everything else is open.

## The screens — design these, in this order

Navigation is a 4-tab bottom bar: **Home · Tests · Learn · Profile**.

### 1. Home
The first thing a student sees. It must answer *what do I do next*, not report what they did.

Real data available from one API call:
- `user.name`, `user.tests_remaining` (integer), `user.plan_type`
- `recent_attempts[]` — each has `exam_name`, `percentage`, `score`, `max_score`,
  `correct_count`, `wrong_count`, `total_questions`, `difficulty`, `submitted_at`
- `scheduled_exams[]` — each has `exam_category_id`, `difficulty`, `scheduled_at`, `status`
- `unread_notifications` (integer)
- Locally: whether a test is currently in progress, with its title, answered count, and time left

Must include a way back into a test the student abandoned — if they background the app mid-test,
that is the single most urgent thing on the screen.

### 2. New test (the flow that starts a paper)
Pick exam (11 options) + difficulty (Easy / Medium / Hard / "AI-Based", which picks from past
performance) → start. Then a ~30 second wait while the AI generates the paper.

**That 30-second wait is a design problem worth solving properly.** Right now it is a spinner.
It is the moment the product's value is actually being created and it currently feels broken.

### 3. The exam player — the most important screen in the product
A timed test. The student is stressed and every tap matters.
- One question at a time: question text, 4 options, Previous / Next
- A countdown timer that must always be visible
- "Mark for review"
- A question palette showing all questions colour-coded: answered / not answered / marked
- Submit, with a confirmation step

Questions can be long (comprehension passages). Some have 2–3 line options. Design for the long
case, not the short one.

Constraint: nothing on this screen may distract. No notifications, no branding, no upsell. If a
student loses marks because of my UI that is unforgivable.

### 4. Result
After submitting: `percentage`, `score`/`max_score`, `correct_count`, `wrong_count`, unanswered,
time taken, and a per-section breakdown. Then a question-by-question review with the student's
answer, the correct answer, and an explanation. Plus an AI analysis block — a few paragraphs of
text about weak topics.

This is the screen students screenshot and share. Make it worth sharing, without inventing
comparisons against other students.

### 5. Tests (the list tab)
Scheduled tests and every past attempt. Filterable by exam. Currently a table with a dropdown —
which is exactly the admin-panel problem.

### 6. Profile
Name, target exams, referral code, settings, logout. Deliberately boring, but it should not look
unfinished.

## What I want back

For each screen:
1. **Layout top to bottom** — every element, its size, its spacing, what data it shows
2. **The colour and type decisions**, as concrete values I can paste into CSS custom properties
3. **All four states** — loading, empty, error, offline. The empty states are where the app
   currently looks most unfinished
4. **What you cut from the current design and why**

Plus, up front:
- **The visual idea in two sentences.** What makes this app look like itself and not like every
  other dark-mode app. This is the part I actually care about.
- A type scale and a spacing scale, as tokens

Write it as a spec precise enough to build from. Prose and concrete values, not a mood board. If
something I have asked for is a bad idea, say so and tell me what to do instead.
