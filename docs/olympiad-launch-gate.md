# Olympiad launch gate

What must be true before `olympiad_enabled` is switched on:

```sql
UPDATE app_settings SET value = 'true' WHERE `key` = 'olympiad_enabled';   -- takes effect within 60s
```

The backend ships with the flag off; nothing below is done by merging the backend PR. Design: [olympiad-design.md](olympiad-design.md).

## Must be true

- [ ] **(a) A frontend exists.** Nothing in `frontend/` knows about olympiad today: no family / class_level picker, no olympiad
  card, no "Report this question" link on results, no handling of `409 bank_not_ready`. With the flag on and no frontend, the
  only visible change is `family`, `classes` etc. on `/exams/categories` and the `olympiad_enabled` field on the dashboard.
- [ ] **(b) The question bank is built AND human-reviewed.** It is empty today. `GET /api/exams/olympiad/spec` must report
  `availability.status: 'ready'` for every (series, class, variant) the picker offers. AI writes drafts only; approving each one
  (`PATCH /api/admin/bank/:id`) is the human step, and a thin bank answers `409 bank_not_ready`, never a live-generated top-up.
  Check `GET /api/admin/bank/coverage` per class.
- [ ] **(c) `docs/migrations/2026-10-olympiad.sql` has been run** on that environment's TiDB (it needs `2026-10-settings.sql` first),
  and the `SHOW COLUMNS` / `SHOW TABLES` checks in [migrations/README.md](migrations/README.md) pass. Without it every `/exams`
  route 500s whether the flag is on or off, so this is a deploy prerequisite, not just a launch one.
- [ ] **(d) The env vars are set** (see the OLYMPIAD / BANK rows in [../DEPLOYMENT.md](../DEPLOYMENT.md)) and both `GEMINI_API_KEY`
  and `ANTHROPIC_API_KEY` exist on the environment where the bank is built (cross-model verification refuses to run without both).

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
