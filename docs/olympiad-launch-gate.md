# Olympiad launch gate

What must be true before `olympiad_enabled` is switched on:

```sql
UPDATE app_settings SET value = 'true' WHERE `key` = 'olympiad_enabled';   -- takes effect within 60s
```

The backend ships with the flag off; nothing below is done by merging the backend PR. Design: [olympiad-design.md](olympiad-design.md).

## Must be true

- [x] **(a) A frontend exists.** Picker with class chips, schedule / start / exam room / results, "Report this question", and
  the `409 bank_not_ready` state are all in `frontend/`.
- [ ] **(b) The question bank is built and approved.** It is empty until someone builds it. `GET /api/exams/olympiad/spec` must
  report `availability.status: 'ready'` for every (series, class, variant) the picker offers; the admin Question bank screen
  ("Student readiness") shows the same thing per class. A thin bank answers `409 bank_not_ready`, never a live-generated top-up.
  Two ways a question becomes servable, and the launch copy must match the one you use:
  - `OLYMPIAD_AUTO_APPROVE=false` (default): AI writes drafts, a human approves each one (`PATCH /api/admin/bank/:id`).
  - `OLYMPIAD_AUTO_APPROVE=true`: a draft that passes every automatic gate, including the second model answering the same key
    cold, is stored as approved with **no human reading it**. Then "human-reviewed" is not true and nothing in the app says it;
    students are told the questions are written by AI and checked by a second AI. The safety net is the student's
    "Report this question" (`OLYMPIAD_FLAG_SUSPEND_AT` auto-suspends) and the reviewer screens, which still list everything.
- [ ] **(c) `docs/migrations/2026-10-olympiad.sql` has been run** on that environment's TiDB (it needs `2026-10-settings.sql` first),
  and the `SHOW COLUMNS` / `SHOW TABLES` checks in [migrations/README.md](migrations/README.md) pass. Without it every `/exams`
  route 500s whether the flag is on or off, so this is a deploy prerequisite, not just a launch one.
- [ ] **(d) The env vars are set** (see the OLYMPIAD / BANK rows in [../DEPLOYMENT.md](../DEPLOYMENT.md)) and both `GEMINI_API_KEY`
  and `ANTHROPIC_API_KEY` exist on the environment where the bank is built (cross-model verification refuses to run without both).

## Filling the bank: what it takes

Per class a paper needs 50 approved questions: Logical Reasoning 15, Mathematical Reasoning 20, Everyday Mathematics 10,
Achievers Section 5. v1 serves classes 6 to 10, so 250 for the series (310 with the 20% spare the admin screen builds by default,
so that one suspended question does not take a class offline: a class is open to students only while EVERY section is at its count).

Admin -> Question bank -> Build -> "Build what is missing" fills only what is short, for one class or all five, one verified
build at a time, and stops at the first refusal. The numbers it works against (run it and read the plan; these are for sizing):

| | Default | What a full empty series needs |
|---|---|---|
| `OLYMPIAD_BUILD_DAILY_CAP` (builds / day, all admins) | 10 | at least **25** builds even if no question is rejected, up to **60** (3 rounds per section). At 10 a day that is 3 days at best. To do it in one day set `OLYMPIAD_BUILD_DAILY_CAP=60` |
| `OLYMPIAD_BUILD_MAX` (questions per build) | 20 | Mathematical Reasoning needs 20 (24 with spare), so it takes 2 builds either way. 40 would halve that |
| `BANK_BUILD_RATE_LIMIT_MAX` (builds / minute) | 3 | not a limit in practice (a real build takes longer than 20 s); the screen waits it out |
| `GLOBAL_DAILY_AI` (provider calls / day, shared with students) | 400 | 4 calls per build: 100 to 240 |
| `FALLBACK_DAILY_PAISE` (the paid Claude check when Gemini writes) | 5000 (Rs 50) | about Rs 1.7 reserved per 20-question build, measured with short stub text, so expect more with real questions: about Rs 43 for 25 builds, about Rs 100 for 60. For a one-day fill raise it to about 12000 |

A build keeps only drafts that pass structure, the model's own re-solve, the duplicate check and the second model, so a 20-question
build yields fewer than 20 (how many fewer needs real keys to measure; it was not measured here). The screen therefore asks for
about 1.5x the gap and gives each section up to 3 builds.

Order on a real environment: migrations (c) -> env vars incl. both keys and `OLYMPIAD_AUTO_APPROVE` (d) -> deploy -> build until
every class says Ready -> flip the flag -> try one paper as a student -> watch the flags screen. There is no button for the
flag; it is the SQL statement at the top of this file.

## Known open items NOT fixed in the backend PR

Decide for each: fix before launch, or accept knowingly.

1. **Double-click `/start` can create two `GeneratedExam` rows and charge twice.** The `findOne` guard and the `create` are not
   atomic. Fix: a `UNIQUE` index on `generated_exams.scheduled_exam_id` (new migration) plus catching
   `SequelizeUniqueConstraintError` in `/start` and re-reading the winner's row (releasing the loser's quota reservations).
   The same race exists in the live-AI path, so this fixes both; it is not olympiad-specific, which is why it was left out of this PR.
2. **The whole bank can be extracted through results.** `bank_id` is stable across students and results return `correct` and
   `solution` after submit, so a script with a few accounts can read every question with its key. Mitigations to consider:
   per-attempt opaque question ids instead of `bank_id`; keep olympiad **out of rankings** until the bank is large enough that
   a leak does not matter; do not market a bank of 50-100 questions per class as a ranked competition.
3. **Editing `correct` or upholding a `wrong_answer` flag does not re-score attempts already taken.** Scores are frozen at submit
   (`answers` holds `correctAnswer` at that moment). A student who was marked wrong by a bad key keeps that score. Needs a
   re-score job (or at least a list of affected attempts per question) before the first flag is upheld on live data.

## Behaviour worth knowing when you flip it

- Switching the flag **off** is a kill switch for *new* olympiad papers only: scheduling, spec and a new `/start` refuse. A paper
  that already exists can still be resumed and submitted, results open, and `POST /attempts/:id/flag` keeps working. Reminders and
  unfinished-test nudges for olympiad exams are suppressed while it is off.
- A flag counts toward auto-suspend (`OLYMPIAD_FLAG_SUSPEND_AT`) only if the student answered that question in that attempt;
  other flags are stored for the reviewer but do not suspend. At most 3 flags per attempt.
- `question_bank.flag_count` is the number of *counting* open flags, not all open flags.
