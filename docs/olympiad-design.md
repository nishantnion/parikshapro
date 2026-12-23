# School Olympiad Mocks — Design

**Date:** 2026-09-30 · **Author:** Tech Lead · **Status:** proposal, not built
**Asked for:** Physics, Chemistry, Mathematics, Biology olympiad mocks for classes 2–12, at
genuine olympiad difficulty.
**Scope of this document:** design only. No application code. Nothing under `backend/` or
`frontend/src/` is touched by this PR.

---

## 0. Restating the problem

The founder wants olympiad mock tests at real olympiad difficulty across four subjects and
eleven school years. Read literally that is 44 new exam configurations. The existing system
defines exams as hardcoded entries in `EXAM_CONFIGS` (`backend/routes/exams.js:42`), generates
every paper live through `generateExamPaper` (`backend/utils/ai.js:142`), and survives
financially only because a coarse, user-agnostic cache key (`ai.js:147`) makes many users share
one generation. 44 categories × 3 difficulties × 2 languages would put 264 new keys into a
66-key cache space that is already only marginally warm, driving the hit rate to roughly zero and
making every olympiad paper a paid generation. So the real problem is not "add an exam type" —
it is "add a product line whose traffic is too thin per configuration for the caching
architecture that pays for everything else." I read "usi difficulty pe" as a hard quality
constraint, not a nice-to-have: a watered-down olympiad mock is a defect, and so is a
correct-looking mock with a wrong answer key.

---

## 1. Recommendation

**Ship olympiad as one `olympiad` family inside `EXAM_CONFIGS` with four or five real exam
*series* (SOF IMO, SOF ISO, NSEJS, and later the NSE/IOQM papers), with class and level as
request *parameters*, not as new categories — and serve every olympiad paper from a
pre-generated, human-reviewed **question bank**, never from a live AI call.** Bank build is an
admin-triggered offline batch job; paper assembly at `/:id/start` becomes a database query that
picks approved questions and materialises them into the exact `exam_data` shape the scoring loop
already expects. That means olympiad adds **zero rows to `question_cache`, zero AI requests to
the user request path, and ₹0 marginal cost per paper served**, and it makes the per-user
personalisation that is currently discarded on every cache hit actually work, for free, because
selection is a `WHERE` clause. The scope I would cut for v1 is everything except **SOF IMO,
classes 6–10** — five banks, ~1,000 questions, roughly 25 hours of human review — because review
labour, not tokens, is the binding constraint (§8.3). Classes 2–5 I would not ship in this app at
all (§4), and IOQM / NSEP Part A2 I would not ship until the numeric-answer and multi-correct
question types exist, because an MCQ-ised IOQM is not an IOQM.

*Alternative rejected:* adding 44 `EXAM_CONFIGS` entries and letting live generation plus the
existing cache handle it. It fails on arithmetic, not taste — see §8.2.

*One line of honesty:* at zero users, building a reviewed question bank for eleven school years
is over-investment; the version that is right at zero users is one bank (IMO class 8) shown to
twenty parents to see if anyone cares. The full range below is designed because it is the
founder's call, and is sequenced so that stopping after Phase 6 still leaves something shippable.

---

## 2. The real exam patterns

All figures checked **2026-09-30**. Rows marked **[UNVERIFIED]** come from coaching-site
secondary sources and must be confirmed against an official brochure before a mock claiming that
pattern ships. Where I could not confirm a pattern, I have said so rather than invented one.

### 2.1 SOF exams — the mass-market ones, and where classes 2–12 actually live

Note a naming change the brief predates: **SOF renamed NSO (National Science Olympiad) to ISO
(International Science Olympiad) for the 2026-27 cycle.** Ship the current name.

| Series | Subject | Classes | Questions | Duration | Marking | Negative | Source |
|---|---|---|---|---|---|---|---|
| **SOF IMO** L1, cls 1–4 | Maths | 1–4 | 35: LR 10×1, Math Reasoning 10×1, Everyday Maths 10×1, Achievers 5×2 = **40 marks** | 60 min | per-section | **None** | [sofworld.org/imo](https://sofworld.org/imo), [vedantu IMO pattern](https://www.vedantu.com/olympiad/imo-exam-pattern) |
| **SOF IMO** L1, cls 5–12 | Maths | 5–12 | 50: LR 15×1, Math Reasoning 20×1, Everyday Maths 10×1, Achievers 5×3 = **60 marks** | 60 min | per-section | **None** | same |
| **SOF IMO** L2 | Maths | 3–12 | 50; LR and Everyday Maths dropped, difficulty raised **[UNVERIFIED]** | 60 min | per-section **[UNVERIFIED]** | None | [vedantu](https://www.vedantu.com/olympiad/imo-exam-pattern) |
| **SOF ISO** (ex-NSO) L1, cls 1–4 | Science | 1–4 | 35: LR, Science, Achievers = 40 marks | 60 min | per-section | **None** | [sofworld.org/iso](https://sofworld.org/iso), [shiksha NSO pattern](https://www.shiksha.com/boards/nso-board-pattern) |
| **SOF ISO** L1, cls 5–10 | Science | 5–10 | 50: LR, Science, Achievers = 60 marks | 60 min | per-section | **None** | same |
| **SOF ISO** L1, cls 11–12 | Phy/Chem + Maths/Bio | 11–12 | 50; sections Physics/Chemistry, Achievers, Mathematics/Biology **[UNVERIFIED]** | 60 min | per-section | None | [shiksha](https://www.shiksha.com/boards/nso-board-pattern) |
| **SOF IEO** | English | 1–12 | 35 (cls 1–4) / 50 (cls 5–12), four sections | 60 min | per-section | **None** | [sofworld.org/ieo](https://sofworld.org/ieo) |

L1 dates 2026-27: IMO Oct 23 / Nov 26 / Dec 10 2026; ISO Oct 30 / Nov 19 / Dec 3 2026
([SOF schedule](https://www.sofolympiadtrainer.com/dateSheetwl.jsp), checked 2026-09-30).

**The structural fact the founder's brief misses: SOF does not split science into Physics /
Chemistry / Biology below class 11.** For classes 1–10 there is one combined "Science" paper. So
"Physics olympiad for class 4" does not exist as a real exam. We either mock the real ISO Science
paper (correct) or invent a paper no child will ever sit (wrong). I recommend the former, and the
picker should therefore offer a *subject* only where the real exam has one.

### 2.2 HBCSE / IAPT national programme — the serious ones, senior school

| Series | Subject | Classes | Questions | Duration | Marking | Source |
|---|---|---|---|---|---|---|
| **NSEP** (Stage I Physics) | Physics | ~11–12 (syllabus to class XII) | **60**: A1 = 48 single-correct, A2 = 12 multi-correct. **216 marks** | 2 h (22 Nov 2026, 08:30–10:30) | A1 **+3 / −1**; A2 **+6 all-or-nothing, no negative** | [HBCSE Science Olympiad 2026-27](https://olympiads.hbcse.tifr.res.in/science-olympiad-2026-2027/), [vedantu NSEP pattern](https://www.vedantu.com/olympiad/nsep-exam-pattern) |
| **NSEC** (Chemistry) | Chemistry | ~11–12 | Reported identical to NSEP **[UNVERIFIED]** | 2 h (22 Nov 2026, 11:30–13:30) | **[UNVERIFIED]** | [HBCSE](https://olympiads.hbcse.tifr.res.in/science-olympiad-2026-2027/) — date only |
| **NSEB** (Biology) | Biology | ~11–12 | Reported identical to NSEP **[UNVERIFIED]** | 2 h (22 Nov 2026, 14:30–16:30) | **[UNVERIFIED]** | same |
| **NSEA** (Astronomy) | Astronomy | ~11–12 | not researched — out of scope (not one of the four subjects) | 2 h (21 Nov 2026) | — | same |
| **NSEJS** (Junior Science) | Phy + Chem + Bio + Maths | 8–10 (primarily 9–10) | **80 MCQ**, 20 per subject | **2 h** | negative marking **−1 per wrong**; positive marks per question **[UNVERIFIED]** | [ALLEN NSEJS](https://allen.in/olympiad/national-standard-examination-in-junior-science), [PW NSEJS syllabus](https://store.pw.live/blogs/olympiad-exams/nsejs-syllabus) |

NSEJS is conducted entirely by IAPT and is **not** administered by HBCSE
([HBCSE 2026-27 page](https://olympiads.hbcse.tifr.res.in/science-olympiad-2026-2027/)).

For 2026-27 HBCSE lists Stage I under the **NSE** names (NSEP/NSEC/NSEB/NSEA), not the IOQ names
used in the 2020–2023 cycles. Some secondary sources still describe a two-part IOQ (1 h objective
+ 2 h subjective). **These two descriptions conflict. Do not build NSEC or NSEB until one
official IAPT brochure for 2026-27 has been read end to end.** This is exactly the case where
guessing produces a mock that is worse than no mock.

### 2.3 Mathematical Olympiad programme

| Stage | Classes | Questions | Duration | Answer format | Source |
|---|---|---|---|---|---|
| **IOQM** | **8–12** (born 1 Aug 2007 – 31 Jul 2014) | **30**, 100 marks: Q1–10 ×2, Q11–20 ×3, Q21–30 ×5 | **3 h** | **integer 00–99 on OMR. Not MCQ.** No negative marking | [PW IOQM pattern](https://www.pw.live/olympiad/exams/ioqm-exam-pattern), [ioqm.mtai.org.in](https://ioqm.mtai.org.in/), [vedantu IOQM](https://www.vedantu.com/olympiad/ioqm) |
| **RMO** | IOQM qualifiers | **6** | **3 h** (15 Nov 2026, 13:00–16:00) | **written proofs** | [HBCSE Maths Olympiad 2026-27](https://olympiads.hbcse.tifr.res.in/mathematical-olympiad-2026-2027/) |
| **INMO** | RMO qualifiers | **6** | **4.5 h** (17 Jan 2027) | **written proofs** | same |

RMO was merged into IOQM in the 2020-21 restructure and has since been reinstated as a distinct
stage between IOQM and INMO — the HBCSE 2026-27 page lists all three.

**RMO and INMO are permanently out of scope.** They are proof-based and human-graded. There is no
version of this product that grades a proof, and an auto-graded "RMO mock" would be a lie.

---

## 3. What the founder asked for vs what exists

| Founder's ask | Reality | Call |
|---|---|---|
| Physics olympiad, classes 2–10 | Does not exist. SOF ISO is combined Science to class 10 | Offer ISO Science; do not invent a class-6 Physics olympiad |
| Chemistry olympiad, classes 2–10 | Same | Same |
| Biology olympiad, classes 2–10 | Same | Same |
| Maths olympiad, classes 2–12 | **Real** — SOF IMO covers classes 1–12 | Ship. This is the strongest product |
| Physics/Chem/Bio, classes 11–12 | **Real** — NSEP/NSEC/NSEB, and ISO splits at class 11 | Ship ISO 11–12; NSE* only after the brochure check and the multi-correct question type |
| Maths, classes 8–12 at true olympiad level | **Real** — IOQM | Ship only after the numeric-answer question type exists |
| Maths + Science, classes 8–10 | **Real** — NSEJS | Good phase-2 candidate; 80 MCQ, fits the existing UI exactly |

---

## 4. Classes 2–5 are a different product

The exams are real — SOF IMO and ISO genuinely run from class 1. The *delivery* is not.

A seven-year-old does not have an email address, does not own the device, does not read a
`tests_remaining` counter, and does not pay. `users` is keyed on a unique email
(`backend/models/index.js`), auth is email + password with an email OTP, and the app's surface
includes a public forum, a free-text AI tutor chat and a billing page. Shipping classes 2–5 into
this app means, minimally:

- **Parent account + child profiles.** A one-to-many `child_profiles` table, every exam artefact
  keyed to a child rather than a user, results and emails addressed to the parent. That is a
  change to auth, to `exam_attempts`, to the dashboard and to billing — not a feature, a
  re-platform of the account model.
- **A different exam room.** Sixty minutes of unsupervised MCQ with a tab-switch counter and an
  anti-cheat blur is not a product for a class-3 child. You need larger targets, no timer pressure
  by default, and a parent-visible session.
- **Forum, tutor chat and referrals off** for child profiles. A free-text chat and a public
  posting surface aimed at under-13s is a moderation liability with no upside.
- **Consent and data protection.** India's DPDP Act imposes obligations around processing
  children's personal data, including verifiable parental consent. I have not read the current
  rule text and will not summarise law I have not read — **this needs a lawyer's answer before a
  single class-2 account is created.** Flagged because the exposure is real and it is cheaper to
  know now than after launch.
- **A content ceiling we cannot clear.** Primary-level IMO/ISO Logical Reasoning is substantially
  *pictorial* — mirror images, paper folding, embedded figures, pattern series. Our generator is
  text-only and the exam room renders text options. We physically cannot produce a large share of
  a real class-3 IMO paper. A text-only class-3 IMO mock is not the exam.

**My honest view: narrow the range to classes 6–12, and within that ship classes 6–10 first.**
Classes 2–5 are a parent-buyer product with a different account model, a different UI and a
content format we cannot generate; chasing them now costs the six months classes 6–12 needs.
Classes 2–5 are designed below (Phase 9) and marked *do not build yet*, because the range is the
founder's call, not mine.

---

## 5. Data model

Production runs `DB_SYNC=none`, so every change below is a written migration, applied to staging
first. **Nothing here alters an existing ENUM or renames an existing column.** Every change is
additive and safe except where flagged.

`config/database.js` pins `createdAt: 'created_at'` / `updatedAt: 'updated_at'` globally with
`underscored: true`. Any new Sequelize model inherits that, so the migration **must** create
`created_at` and `updated_at` columns — every "Invalid Date" bug this project has had came from
forgetting this. New models get no `define` overrides.

### 5.1 New table — `question_bank` (ADDITIVE, SAFE)

```sql
CREATE TABLE question_bank (
  id             CHAR(36)     NOT NULL,
  series_id      VARCHAR(30)  NOT NULL,                  -- 'sof_imo' | 'sof_iso' | 'nsejs' | ...
  class_level    TINYINT      NOT NULL,                  -- 2..12
  variant        VARCHAR(30)  NOT NULL DEFAULT 'level1', -- 'level1' | 'level2'
  section_name   VARCHAR(80)  NOT NULL,                  -- MUST equal the series section name exactly
  language       VARCHAR(5)   NOT NULL DEFAULT 'en',
  q_type         VARCHAR(20)  NOT NULL DEFAULT 'MCQ',    -- 'MCQ' | 'MULTI' | 'INTEGER'
  topic          VARCHAR(120)          DEFAULT NULL,
  question       TEXT         NOT NULL,
  question_hi    TEXT                  DEFAULT NULL,
  options        JSON                  DEFAULT NULL,     -- NULL for INTEGER type
  options_hi     JSON                  DEFAULT NULL,
  correct        VARCHAR(16)  NOT NULL,                  -- 'A' | 'AC' | '42'
  solution       TEXT                  DEFAULT NULL,
  solution_hi    TEXT                  DEFAULT NULL,
  marks          FLOAT        NOT NULL DEFAULT 1,
  negative       FLOAT        NOT NULL DEFAULT 0,
  review_status  VARCHAR(20)  NOT NULL DEFAULT 'draft',  -- 'draft'|'approved'|'rejected'|'suspended'
  reviewed_by    CHAR(36)              DEFAULT NULL,
  reviewed_at    DATETIME              DEFAULT NULL,
  reject_reason  VARCHAR(255)          DEFAULT NULL,
  source_model   VARCHAR(50)           DEFAULT NULL,
  verifier_ok    TINYINT(1)   NOT NULL DEFAULT 0,
  content_hash   CHAR(64)     NOT NULL,
  times_served   INT          NOT NULL DEFAULT 0,
  flag_count     INT          NOT NULL DEFAULT 0,
  created_at     DATETIME     NOT NULL,
  updated_at     DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bank_hash (content_hash),
  KEY ix_bank_pick (series_id, class_level, variant, section_name, review_status, language),
  KEY ix_bank_review (series_id, class_level, review_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

`content_hash` is `sha256(lower(trim(question)))`, and the unique index is the whole dedupe
strategy: a re-run of the build job cannot insert the same question twice, and a bank can be
topped up incrementally without a separate dedupe pass.

### 5.2 New table — `question_flags` (ADDITIVE, SAFE)

```sql
CREATE TABLE question_flags (
  id               CHAR(36)     NOT NULL,
  bank_question_id CHAR(36)     NOT NULL,
  user_id          CHAR(36)     NOT NULL,
  attempt_id       CHAR(36)              DEFAULT NULL,
  reason           VARCHAR(30)  NOT NULL,   -- wrong_answer|ambiguous|typo|off_syllabus|other
  note             VARCHAR(500)          DEFAULT NULL,
  status           VARCHAR(20)  NOT NULL DEFAULT 'open',  -- open|upheld|dismissed
  created_at       DATETIME     NOT NULL,
  updated_at       DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_flag_once (bank_question_id, user_id),
  KEY ix_flag_open (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

`uq_flag_once` is load-bearing: without it one annoyed user can flag a good question into
suspension on their own.

### 5.3 Additive columns on existing tables (ADDITIVE, SAFE)

```sql
ALTER TABLE scheduled_exams ADD COLUMN class_level   TINYINT     NULL AFTER exam_category_id;
ALTER TABLE scheduled_exams ADD COLUMN paper_variant VARCHAR(30) NULL AFTER difficulty;
ALTER TABLE exam_attempts   ADD COLUMN class_level   TINYINT     NULL AFTER exam_category_id;
ALTER TABLE exam_attempts   ADD COLUMN paper_variant VARCHAR(30) NULL AFTER difficulty;
ALTER TABLE generated_exams ADD COLUMN source        VARCHAR(20) NOT NULL DEFAULT 'ai';  -- 'ai'|'bank'
ALTER TABLE users           ADD COLUMN class_level   TINYINT     NULL;
```

All nullable or defaulted, all add-column, all online DDL on TiDB. Old rows read back as `NULL` /
`'ai'`, which is exactly the right meaning. Roll back by dropping the columns; no data loss for
non-olympiad rows.

### 5.4 What I am deliberately NOT changing (NEEDS-A-DECISION — and the decision is no)

- **`scheduled_exams.difficulty` stays `ENUM('Easy','Medium','Hard','AI-Based')`.** Olympiad
  difficulty is a property of the series and the variant, not a slider. Widening a live ENUM in
  TiDB for a value that carries no meaning for 11 of 12 exam types is a schema change bought for
  nothing. `paper_variant` carries `level1` / `level2`; for olympiad rows `difficulty` is written
  as `'Medium'` and ignored, and the UI never shows it. If a future reviewer wants the ENUM
  widened, they need a reason that is not cosmetic.
- **`ExamCategory` stays dead.** It is seeded by `config/seed.js` and read by nothing. The
  temptation is to "finally use it" for 44 olympiad rows. I am saying no, for two reasons. First,
  `EXAM_CONFIGS` is code: versioned, reviewed, and deployed atomically with `forCandidate`, the
  ratio-scaling in `/:id/start` and the scoring loop that all depend on its shape. A DB-driven
  config introduces a second source of truth that can be edited without a PR and can break every
  paper in production with one bad row — on a project that runs `DB_SYNC=none` precisely because
  schema drift is feared. Second, olympiad does not need 44 rows; it needs **4–5 series entries
  plus a class parameter**, which is a comfortable size for a code constant. Decision: add a
  comment at `models/index.js` marking `ExamCategory` as dead with a ticket to drop the table and
  the seed block, and do not touch it in any olympiad PR (one PR, one concern).

### 5.5 Storage note (known debt, with the number)

`generated_exams` stores the full paper JSON per student. A 50Q olympiad paper is roughly
50 × 550 tokens × 4 chars ≈ **110 KB**. At the TiDB Starter 5 GiB row-storage figure quoted in
`docs/unit-economics.md` §3 that is ~47,000 olympiad papers. Storing bank id references instead
would cut it ~50×, but the results screen reads `exam_data` directly and the paper must be
immutable once served. **Keep the full copy; revisit at 20,000 stored papers.** Written down so
it is a decision, not an oversight.

---

## 6. Contracts

### 6.1 `GET /exams/categories` (shape change — both sides land in one PR)

Each category gains three optional fields. **`marking_scheme` is retained unchanged** so the
existing picker line `+{marking_scheme.correct}/-{marking_scheme.wrong}` keeps rendering; for
olympiad it carries the modal per-question value and `sections[].marking` carries the truth.

```jsonc
{
  "categories": [
    {
      "id": "jee", "name": "JEE Main",
      "family": "competitive",                  // NEW: "competitive" | "olympiad"
      "sections": [{ "name": "Physics", "count": 30 }],
      "total_questions": 90, "duration_minutes": 180,
      "marking_scheme": { "correct": 4, "wrong": -1 }
    },
    {
      "id": "sof_imo", "name": "SOF IMO",
      "family": "olympiad",                     // NEW
      "classes": [2,3,4,5,6,7,8,9,10,11,12],    // NEW: classes this series serves
      "variants": [                             // NEW: replaces the difficulty control
        { "id": "level1", "label": "Level 1" },
        { "id": "level2", "label": "Level 2" }
      ],
      "sections": [                             // default shape; real shape comes from 6.2
        { "name": "Logical Reasoning",      "count": 15, "marking": { "correct": 1, "wrong": 0 } },
        { "name": "Mathematical Reasoning", "count": 20, "marking": { "correct": 1, "wrong": 0 } },
        { "name": "Everyday Mathematics",   "count": 10, "marking": { "correct": 1, "wrong": 0 } },
        { "name": "Achievers Section",      "count": 5,  "marking": { "correct": 3, "wrong": 0 } }
      ],
      "total_questions": 50, "duration_minutes": 60,
      "marking_scheme": { "correct": 1, "wrong": 0 }
    }
  ]
}
```

**Owner:** `dev-backend` writes the endpoint; `dev-frontend` reads `family` to group the picker
and `sections[].marking` to render the per-section line. Neither merges without the other.
**Contract test (required):** `marking_scheme.correct` and `marking_scheme.wrong` are present and
numeric on **every** category. That test is what stops someone "tidying up" the duplicated field
later and blanking the picker.

### 6.2 `GET /exams/olympiad/spec?series_id=sof_imo&class_level=7&variant=level1` (NEW)

```jsonc
// 200
{
  "series_id": "sof_imo", "class_level": 7, "variant": "level1",
  "name": "SOF IMO Level 1 — Class 7",
  "sections": [{ "name": "Logical Reasoning", "count": 15, "marking": { "correct": 1, "wrong": 0 } }],
  "total_questions": 50, "total_marks": 60, "duration_minutes": 60,
  "availability": { "status": "ready", "approved_questions": 212, "required": 50 }
}
// 200 with availability.status = "building" | "unavailable"  -> picker shows "Coming soon", no Start button
// 400 { "error": "Unknown series" } | { "error": "sof_imo does not serve class 7" }
```

`availability` is the single field that keeps the UI honest: the picker must never offer a Start
button for a spec with no bank. **Owner:** backend defines; frontend must not hardcode any pattern
locally.

### 6.3 `POST /exams/schedule` (additive)

Request gains two optional fields; everything else is unchanged.

```jsonc
{ "exam_category_id": "sof_imo", "class_level": 7, "paper_variant": "level1",
  "difficulty": "Medium", "num_questions": 50, "language": "en", "scheduled_at": "..." }
```

Rules:

- If the category's `family === 'olympiad'`, `class_level` is **required** and must be in the
  series' `classes` → else `400 { "error": "class_level is required for olympiad papers" }`.
- `paper_variant` defaults to `'level1'`; must be one of the series' variants.
- For olympiad, `difficulty` is accepted and stored but has **no effect**; `'AI-Based'` is
  **rejected** with `400 { "error": "Adaptive difficulty does not apply to olympiad papers" }`
  rather than silently ignored (see §9.1).
- `TEST_MODE_QUESTIONS` continues to cap non-olympiad papers. **Olympiad papers are exempt** —
  they are 35/50/80 questions by nature, cost ₹0 to assemble from a bank, and a 15-question "IMO
  mock" is not an IMO mock. This exemption is the reason the bank must land *before* the route
  change, not after.

### 6.4 `POST /exams/:id/start` — assembly contract

When `family === 'olympiad'` the handler calls `assembleFromBank(...)` instead of
`generateExamPaper(...)`. It **must** return exactly the shape `generateExamPaper` returns, so
nothing downstream changes:

```jsonc
{
  "exam_title": "SOF IMO Level 1 — Class 7 Mock",
  "total_marks": 60,              // SUM of q.marks, NOT produced * marking.correct
  "duration_minutes": 0,          // caller overwrites, as today
  "sections": [
    { "name": "Logical Reasoning",
      "questions": [
        { "id": 1,                 // paper-local, renumbered 1..N across the whole paper
          "bank_id": "<uuid>",     // NEW, server-only — stripped by CANDIDATE_FIELDS
          "type": "MCQ", "question": "...",
          "options": ["A) ...","B) ...","C) ...","D) ..."],
          "correct": "B", "topic": "Number Series", "difficulty": "Olympiad",
          "solution": "...", "marks": 1, "negative": 0 } ] }
  ]
}
```

Three invariants that are easy to break and expensive to break:

1. **Answers are keyed `"<sectionIndex>-<questionIndex>"`, not by question id.** Section order and
   question order are frozen the moment the `GeneratedExam` row is written, and `/:id/start`
   already reuses an existing row. **Never re-assemble a paper for an existing
   `scheduled_exam_id`** — a reshuffle silently re-scores every saved answer against the wrong
   question. The existing `findOne({ where: { scheduled_exam_id } })` guard covers this; any
   refactor that touches it needs a test.
2. **`total_marks` must be the sum of per-question `marks`.** Today `ai.js` computes
   `produced * markingScheme.correct`, which is correct only when every question is worth the
   same. An IMO paper with a 3-mark Achievers section would be scored out of 50 instead of 60, and
   `percentage` (computed against `attempt.max_score`) would be wrong for every student. This is
   the single highest-risk line in the change. The scoring loop itself already reads `q.marks` and
   `q.negative` per question, so no change is needed there — only in the assembler.
3. **`bank_id` must not reach the browser.** `CANDIDATE_FIELDS` (`exams.js:31`) is an allow-list,
   so `bank_id` is stripped automatically — that is the allow-list earning its keep. The submit
   loop reads it from the stored `exam_data` and writes `bankId` into `processedAnswers` so that
   flagging and anti-repeat selection have something to key on.

### 6.5 `POST /exams/attempts/:id/flag` (NEW)

```jsonc
// request
{ "bank_id": "<uuid>", "reason": "wrong_answer", "note": "optional, <=500 chars" }
// 201 { "flagged": true }
// 400 unknown reason / bank_id not present in this attempt's paper
// 409 { "error": "Already flagged" }
// 403 attempt not submitted yet    <- a flag before submit is an answer-key probe
```

### 6.6 Admin endpoints (NEW, `role in ('admin','superadmin')`)

- `POST /admin/bank/build` `{ series_id, class_level, variant, per_section }` → `202 { job_id }`.
  Long-running; writes `review_status='draft'`. **Must refuse to run if an identical build is
  already in flight**, or two concurrent builds double the token spend and collide on
  `uq_bank_hash`.
- `GET /admin/bank?series_id&class_level&review_status` → paginated drafts with solutions.
- `PATCH /admin/bank/:id` `{ review_status, correct?, question?, solution?, reject_reason? }`.
- `GET /admin/flags?status=open` and `PATCH /admin/flags/:id`.

---

## 7. Cache strategy

**The olympiad cache key is: there isn't one.** Olympiad papers never call `generateExamPaper`,
so they add **zero keys** to `question_cache` and zero requests to the Gemini RPD budget at serve
time. The existing 66-key space is untouched.

The caching that does happen moves offline and changes unit:

| | Today (live generation) | Olympiad (bank) |
|---|---|---|
| Unit that is cached | a whole paper | a single question |
| Sharing key | `exam:<name>:<diff>:<lang>:<sections>:<+>:<−>` | `(series_id, class_level, variant, section_name, language)` |
| TTL | 6 hours | none — a bank is durable until a question is suspended |
| Papers per generation | ~1–6 at current traffic | unbounded |
| Two users, same options, same hour | **identical paper** | different papers from the same bank |
| Per-user weak-topic targeting | computed, then **discarded on a cache hit** | real, and free — it is an `ORDER BY` |

**What stops the bank fragmenting into uselessness:**

1. **A bank is per-class, not per-user and not per-difficulty.** Cardinality is
   `series × class × variant` — for the recommended v1 that is `1 × 5 × 1 = 5` banks. Even the
   founder's full range is `4 series × 11 classes × 2 variants = 88` banks, and a bank is a
   durable asset built once, not a 6-hour cache line that must be re-earned daily.
2. **Hard rule: a cold bank returns `409` with `reason: 'bank_not_ready'`, it does not fall back to live generation.** This is the
   whole discipline. One "helpful" fallback line and every unpopular (series, class) combination
   silently becomes a paid, uncached generation — the exact failure mode this design exists to
   avoid. Any live AI call reachable from an olympiad request path is a blocking review finding.
3. **Language is a column on the bank row, not a separate bank.** Hindi is written back onto the
   same `question_bank` row (`question_hi`, `options_hi`, `solution_hi`) by a one-off admin job.
   That makes Hindi a ₹0-marginal feature for olympiad, unlike the rest of the product where
   `translateToHindi` is paid per attempt and is the only true per-user AI cost
   (`docs/unit-economics.md` §1.5). Do not translate any bank until someone asks.
4. **Anti-repeat instead of anti-duplication.** Selection excludes bank ids the student has seen in
   their last N attempts, read from `processedAnswers[].bankId`. With a 200-question bank and a
   50-question paper that is four distinct papers before any repeat, and repeats after that are a
   feature (spaced repetition), not a bug.

**Contests and anti-cheat, in one line:** the bank *solves* the "everyone gets the same paper"
problem for practice and *enables* the opposite for contests — a contest pins one assembled
`generated_exam_id` that all entrants share. Noted, not built (contests are half-built and already
take money; that is its own PR).

---

## 8. Cost

All figures computed with the model in `docs/unit-economics.md`: 200 input tokens per chunk,
₹96 = $1, Gemini 3.5 Flash-Lite paid $0.30/$2.50 per MTok (batch $0.15/$1.25), Claude Haiku 4.5
$1.00/$5.00 (batch $0.50/$2.50). Chunking replays `ai.js:166-177`; the 15Q column replays the
ratio-scaling at `exams.js:207-210`. Unit-economics measures **370 output tokens/question** for
existing MCQs; olympiad solutions run longer, so **550 tok/question [EST]** is shown alongside.

### 8.1 Marginal cost of ONE olympiad paper by live generation (the option I am rejecting)

| Paper | Q | chunks | Gemini free | Gemini paid @370 | @550 | Haiku @370 | @550 |
|---|---|---|---|---|---|---|---|
| IMO/ISO class 5–12, full | 50 | 5 | ₹0 | ₹4.47 | **₹6.63** | ₹8.98 | **₹13.30** |
| IMO/ISO class 5–12, at `TEST_MODE_QUESTIONS=15` | 16 | 4 | ₹0 | ₹1.44 | ₹2.14 | ₹2.92 | ₹4.30 |
| IMO/ISO class 2–4, full | 35 | 4 | ₹0 | ₹3.13 | ₹4.64 | ₹6.29 | ₹9.32 |
| IMO/ISO class 2–4, at 15Q | 14 | 4 | ₹0 | ₹1.27 | ₹1.87 | ₹2.56 | ₹3.77 |
| NSEJS, full | 80 | 8 | ₹0 | ₹7.15 | **₹10.61** | ₹14.36 | **₹21.27** |
| NSE* (48 + 12), full | 60 | 5 | ₹0 | ₹5.36 | ₹7.95 | ₹10.75 | ₹15.94 |
| IOQM, full | 30 | 3 | ₹0 | ₹2.68 | ₹3.98 | ₹5.39 | ₹7.98 |

Haiku fallback is ~2.0× Gemini at every size, consistent with unit-economics §1.4.

**Put that against the revenue line.** Unit-economics §6 fixes the target at **AI cost per paper
served below ₹0.44**, derived from the ₹499 elite plan. A live-generated olympiad paper at a cache
multiplier of 1 costs **₹6.63 — fifteen times the budget.** It needs a multiplier of ~15 to break
even, and §8.2 shows it would get roughly 1.

### 8.2 What 44 combinations do to the cache and the free tier

| | Today | Naive: 44 olympiad categories | Bank design |
|---|---|---|---|
| Cache keys | 11 × 3 × 2 = **66** | 66 + (44 × 3 × 2) = **330** | **66** (unchanged) |
| Theoretical max paid generations/day @6h TTL | 264 | **1,320** | 264 |
| Generation requests/day to hold the keys warm | 264 × ~3 ≈ 790 | 1,320 × ~4.5 ≈ **5,940** | 790 |
| vs. the ~500 RPD free-tier ceiling (unit-economics §3 #3, **UNVERIFIED**) | ~1.6× over | **~12× over** | ~1.6× over |
| Realistic olympiad cache-hit rate in year one | — | **≈ 0** | n/a — no cache involved |
| Cache multiplier for olympiad | — | **≈ 1** (needs ≥ 18) | **∞** |

The middle column is the whole argument in one table. The free tier cannot hold a 330-key space
warm at any traffic level, so every olympiad paper is a miss, so the marginal cost per paper is
the full ₹4.47–₹10.61 from §8.1 forever, with no path to amortisation. Olympiad traffic is
*structurally* thin per key — the class-4 Chemistry cohort at 100 MAU is one child — which is
exactly the traffic shape a shared-paper cache cannot serve.

Secondary breakage worth naming: the **Gemini RPM** ceiling already binds at 2–3 concurrent
generations (unit-economics §3.1), and `callAI` catches *any* Gemini error and silently spends on
Claude. Adding a product line that is 100% cache-miss turns every olympiad user into a Claude user
during any burst, at 2× cost, with no spend guard.

### 8.3 Cost of the bank design

Build cost per (series, class, variant), 200 questions at 550 output tokens, ~14 chunks with
longer exemplar-carrying prompts (800 input tokens/chunk):

| Path | Cost per 200-question bank |
|---|---|
| **Gemini free tier** (14 requests — trivially under RPD) | **₹0** |
| Gemini paid, batch | ₹13.36 |
| Gemini paid, standard | ₹26.72 |
| Haiku, batch | ₹26.94 |
| + cross-model verifier pass (Haiku, 200 × 340 in / 80 out) | +₹14.21 standard, +₹7.10 batch |
| **Realistic all-in, built + verified** | **₹0 – ₹41** |

| Scope | Banks | Questions | Token cost (paid, batch) | **Human review @90 s/q** |
|---|---|---|---|---|
| **Recommended v1** — IMO, classes 6–10 | 5 | 1,000 | **₹67** | **~25 h** |
| Phase 2 — + ISO, classes 6–10 | 10 | 2,000 | ₹134 | ~50 h |
| Founder's full range — 4 subjects × 11 classes | 44 | 8,800 | **₹588** | **~220 h** |

**Read that last row twice.** The full range costs about ₹600 in tokens and about **220 hours of
someone solving olympiad problems by hand** — five and a half full-time weeks. Tokens are free;
the reviewer is the constraint, and no prompt improvement changes that. This is the single number
that should drive the scope decision.

**Marginal cost per olympiad paper served, once a bank exists: ₹0.** No AI call, one indexed
`SELECT`, one JSON write. Against a ₹0.44 budget, that is the only version of this feature that
works at the plan prices in `backend/routes/payments.js`.

---

## 9. Prompt changes

`generateExamPaper`'s prompt (`ai.js:179-202`) works for JEE because the model has seen a million
JEE questions. Ask it for "SOF IMO Class 4 Everyday Mathematics" and it returns harder textbook
arithmetic. Eight things it needs and does not have:

1. **A gotcha that must be fixed first.** `callGemini` (`ai.js:75-90`) sends only `prompt` — **the
   `system` string never reaches Gemini**, only Claude. Any style rule placed in `system` is
   invisible on the primary path. Every olympiad instruction goes in `prompt`.
2. **Class and syllabus boundary, explicitly.** "Class 7. Use only concepts in the NCERT class 7
   syllabus and below. No algebra beyond linear equations in one variable, no trigonometry, no
   calculus, no coordinate geometry." Without a stated ceiling the model writes a class-10
   question and labels it class 7. This is the most common failure mode.
3. **Exemplars, per (series, section, class band).** Two or three past-paper-style worked examples
   embedded in the prompt. Highest-leverage change by a distance: it is the only reliable way to
   convey "olympiad style" as opposed to "harder". Cost ~400–600 extra input tokens per chunk, and
   input is under 1% of the bill (unit-economics §1.2) — effectively free.
4. **A style definition with explicit negatives.** For Achievers / olympiad sections: *"An olympiad
   question is a short puzzle requiring an insight or a non-obvious construction. It is NOT a
   textbook question with bigger numbers. Reject any question whose full solution is a single
   formula substitution. Prefer invariants, counting arguments, working backwards, parity,
   pigeonhole, casework."* The current prompt's "realistic, exam-standard questions matching the
   actual {examName} pattern" carries none of this.
5. **Distractor discipline.** *"Each wrong option must be the result of a specific plausible error
   — a sign slip, an off-by-one, the wrong formula. Never a random number. The correct answer must
   not be identifiable as the only 'nice' value."* Olympiad answer keys get caught precisely here.
6. **Self-verification in the output.** Require an extra field the model fills by solving the
   question again independently: `"answer_check": "<recompute from scratch; state the letter you
   get>"`. Any question where `answer_check` disagrees with `correct` is auto-rejected before a
   human sees it. Cost ~60 output tokens per question.
7. **Per-section marking in the prompt.** The chunk prompt currently interpolates one paper-wide
   `markingScheme`. Olympiad sections differ (IMO Achievers is 3 marks; NSEP A1 is +3/−1 and A2 is
   +6/0). Each chunk must receive its own section's marking.
8. **Subject-specific guards.**
   - *Biology:* "No question that depends on a numeric value specific to one textbook edition. No
     'which of the following is NOT' over a long list. Every question must be answerable from a
     stated principle, not from recall of a table."
   - *Lower-class Maths:* "Do not produce any question requiring a diagram, figure, mirror image,
     paper folding, or pattern image — the platform renders text only. If the natural question
     needs a figure, write a different question." Without this the model happily emits "Which
     figure completes the series?" with no figures, which is unanswerable and will ship.

### 9.1 Difficulty vocabulary, and `getAIDifficulty`

The `Easy/Medium/Hard` enum is meaningless here. "Hard SSC" is a harder quantitative-aptitude
question; "olympiad" is a different *kind* of question. Olympiad gets its own vocabulary, carried
by `paper_variant`:

| Value | Meaning | Prompt intent |
|---|---|---|
| `level1` | SOF Level 1 paper as sat by every entrant | mixed; the Achievers section carries the olympiad-grade items |
| `level2` | SOF Level 2, top 5% qualifiers | every item olympiad-grade; no routine items |

**`getAIDifficulty` does not apply and must be switched off for olympiad.** It maps a recent-score
average to Easy/Medium/Hard (`ai.js:379-385`). Olympiad scores are low by construction — IOQM
cutoffs sit far below what would read as "doing badly" on a JEE mock — so an adaptive loop would
drive every student to `Easy`, and "easy olympiad" is the one thing the founder explicitly ruled
out. `/schedule` therefore rejects `AI-Based` for olympiad with a 400 rather than silently mapping
it, because a silent mapping is how "usi difficulty pe" quietly stops being true.

What replaces adaptation: **weak-topic targeting at selection time**, which with a bank is a free
`ORDER BY (topic IN (:weakTopics)) DESC`. That is strictly better than what exists today, where
the weak-topic list is computed per user at `exams.js:198-204` and then thrown away on every cache
hit.

---

## 10. Quality gate

Realistic quality, stated plainly: a general-purpose LLM writing class-9 IMO questions produces
work that *looks* right and is wrong often enough to matter. Before any gating I would expect an
error rate in the low tens of percent — worst on geometry, combinatorics and multi-step counting,
best on single-concept algebra and stoichiometry. That is tolerable for a JEE practice paper where
a student shrugs at one odd question. It is unacceptable here: this audience checks answers, and a
wrong key in a class-9 IMO mock gets screenshotted by a parent.

Five gates, in order. A question reaches a student only after passing all five.

**Gate 1 — automated structural check** (free, in the build job). Valid JSON; exactly 4 options for
`MCQ`; `correct` is a valid option letter; no duplicate option text; solution present and ≥ 40
characters; balanced LaTeX delimiters and braces; `content_hash` not already present;
`marks`/`negative` match the section's marking. Reject, do not repair.

**Gate 2 — self-check** (≈60 output tokens/question). The `answer_check` field from §9.6 disagrees
with `correct` → auto-reject.

**Gate 3 — cross-model verification** (~₹7–14 per 200-question bank). A *different* provider from
the one that generated it answers the question cold, without the key. Disagreement → auto-reject.
Generate on Gemini, verify on Haiku. **This is the best ₹14 in the entire design** and it should
never be cut for cost.

**Gate 4 — human review.** Here is the uncomfortable arithmetic. Reviewing a random 30 of 200 with
zero defects bounds the true defect rate at roughly 10% with 95% confidence (rule of three).
**10% is not good enough for a paid olympiad product.** A credible claim below ~2% requires
reviewing ~150 per bank. So:

> **Review 100% of the first bank for each (series, class) that ships.** Sampling — 30 per batch,
> ship only at 30/30 — is permitted only for *top-up* batches added to a bank that has already
> passed a full review once.

At 90 seconds a question that is ~5 hours per 200-question bank. It is the real cost of this
feature and there is no way to buy it down with tokens.

**Gate 5 — production signal.** The per-question flag button (§6.5). Any bank question reaching
**2 distinct-user flags** is auto-`suspended` and stops being served immediately, pending review.
Suspension is instant and reversible; that property is what makes a wrong key survivable.

### 10.1 Exclusions on quality grounds

| Band | Call | Reason |
|---|---|---|
| **Classes 2–5, all subjects** | **Exclude** | A large share of primary IMO/ISO Logical Reasoning is pictorial — mirror images, paper folding, figure series. Text-only generation cannot produce them and will fake them. A format ceiling, not a prompt problem. |
| **Biology, all classes** | **Exclude from v1**; if shipped later, **100% human review, no sampling ever** | Highest factual-error rate of the four and the only one with no computational self-check — Gates 2 and 3 are near-useless because a confidently wrong fact is confidently reproduced by both models. Errors are also the most quotable ("this is just wrong"). |
| **Chemistry, classes 6–10** | Exclude from v1 | No real exam to mock — ISO is combined Science below class 11. Ship ISO Science instead. |
| **Maths, classes 6–10 (SOF IMO)** | **Ship** | Real exam, real class-wise pattern, computationally checkable, strongest demand |
| **Maths, classes 8–12 (IOQM)** | Ship after the `INTEGER` question type | Integer-answer format is checkable and the style is well represented in training data. MCQ-ising it would be the wrong shape. |
| **Physics/Chemistry, classes 11–12 (NSE*)** | Ship after the brochure check **and** the `MULTI` type | Pattern conflict unresolved (§2.2); Part A2 needs multi-correct scoring |

---

## 11. UI impact (description only — no code in this PR)

**The problem to avoid:** 44 cards in the picker grid at `frontend/src/pages/index.jsx:259`.

**The shape instead — one extra card, then one extra step.**

1. **Picker grid, step 1.** `/exams/categories` now returns `family`. The grid renders
   `family: 'competitive'` exactly as today, then a separate labelled row — "School Olympiads" —
   with one card per *series* (IMO, ISO, NSEJS…), not per class and not per subject. That is 3–5
   new cards, not 44. `EXAM_ICONS` / `EXAM_LABELS` / `EXAM_COLORS` gain one entry per series.
2. **Step 2 appears only when an olympiad card is selected.** A single horizontally scrollable row
   of class chips (2 … 12). Default is `users.class_level` when set. Classes the series does not
   serve are simply **absent**, except where an absence needs explaining ("IOQM starts at class 8"
   as one line of muted text) — hide rather than grey out, so the row stays short.
3. **Once a class is on the profile**, step 2 collapses to a one-line "Class 7 · change", and
   olympiad is one tap deeper than a normal exam, not three.
4. **Subject is implied by the series, not chosen separately.** IMO is Maths. ISO is Science for
   classes 6–10 and splits at 11–12. There is no Physics-class-4 tile because there is no
   Physics-class-4 exam; inventing one in the UI is how a product starts lying.
5. **The difficulty control is replaced for olympiad** by a Level 1 / Level 2 segmented control
   driven by `variants`. `AI-Based` is not offered (§9.1).
6. **Questions dropdown.** Olympiad papers are 35/50/80 by nature and cost ₹0 to assemble, so
   olympiad is the first thing in this product where "Full Paper" is genuinely available. The
   "capped at 15Q" copy at `index.jsx:283` must not render for olympiad — it would be both wrong
   and a bad look.
7. **Confirmation line** reads from `/exams/olympiad/spec`: "SOF IMO Level 1 · Class 7 · 50Q ·
   60 min · no negative marking". Never compute this client-side.
8. **Availability.** `availability.status !== 'ready'` renders "Coming soon" on the class chip and
   disables Start. Never a spinner that ends in a 409.
9. **Results screen** gains a small "Report this question" link per question, for `source: 'bank'`
   papers only, posting to §6.5 — plus a one-line visible promise that flagged questions are
   reviewed. A wrong key with a visible, fast correction path is a recoverable incident; a wrong
   key with no reporting route is a screenshot.
10. **Copy to change.** `/schedule` currently advertises "AI generates a unique paper every time •
    Never repeats" (`index.jsx:245`). That is already untrue for cached papers; for bank papers it
    is *nearly* true but should read honestly, e.g. "A fresh paper drawn from a reviewed olympiad
    question bank."

---

## 12. Sequencing

One PR per phase, each against `master`, each green in CI. `reviewer-logic` on all of them;
`reviewer-security` required on 4, 6 and 7 (admin surface, user data, public endpoint).

| # | PR | Scope | "Done" means |
|---|---|---|---|
| 1 | `docs/olympiad-design` | This document | Merged. Founder has explicitly signed off on the scope cut in §1 |
| 2 | `chore/question-bank-schema` | Migration SQL from §5.1–5.3 + Sequelize models. **No route changes.** | Migration applied to staging TiDB with `DB_SYNC=none`; models load; `created_at`/`updated_at` verified present and round-tripping as snake_case in a JSON response; rollback script tested |
| 3 | `feat/olympiad-exam-configs` | `EXAM_CONFIGS` olympiad family + `/exams/categories` additive fields + `/exams/olympiad/spec`. **Backend and frontend in the same PR.** | Existing picker renders byte-identically; contract test asserts `marking_scheme` present and numeric on every category; `/spec` returns correct shapes for IMO classes 6–10 |
| 4 | `feat/bank-build-job` | Admin build endpoint, prompt v2 with exemplars, Gates 1–3. Writes `review_status='draft'`. **No student-facing change.** | One bank (SOF IMO, class 7, level1) built: ≥200 drafts, Gate 1–3 rejection counts logged, actual token cost logged and compared to the ₹13–41 estimate in §8.3 |
| 5 | `feat/bank-review-ui` | Admin list / approve / reject / edit | Founder clears a 200-question bank in one sitting; approve/reject is one keystroke; rejections carry a reason |
| 6 | `feat/olympiad-papers` | `assembleFromBank`, `/schedule` accepts `class_level`/`paper_variant`, `/:id/start` routes olympiad to the assembler, **409 `bank_not_ready` on a cold bank, never a fallback**. Picker step 2. **Both sides, one PR.** | A student takes a 50Q IMO class-7 mock end to end; `total_marks` = 60 not 50; `question_cache` gains **zero** rows; no AI request fires; scoring and resume verified against the `"<section>-<question>"` key |
| 7 | `feat/question-flags` | Flag endpoint, results-screen link, auto-suspend at 2 distinct flags | Flagging a question twice removes it from the next assembled paper without a deploy |
| 8 | `feat/question-types` | `INTEGER` and `MULTI` types end to end: bank, assembler, ExamRoom input, scoring, autosave validation | An IOQM-shaped 30Q integer paper and an NSEP-shaped 48+12 paper both score correctly; the `/progress` key/value validation accepts `"42"` and `"AC"` |
| 9 | *(deferred — do not build)* | Parent accounts, child profiles, simplified exam room for classes 2–5 | Not started until classes 6–12 has paying users and a lawyer has answered §4 |

Stop-and-reassess point: **after Phase 6.** If five IMO banks and a working paper produce no usage,
Phases 7–9 are wasted, and the ~25 review hours were the cheapest possible way to find out.

---

## 13. What I am deliberately not building

- **Live AI generation for olympiad.** Not as a fallback, not "just for cold banks", not behind a
  flag. §8.2 is the reason. Any code path where an olympiad request can reach `generateExamPaper`
  is a blocking review finding.
- **44 exam categories.** Class and variant are parameters; 4–5 series are categories.
- **`ExamCategory` becoming the source of truth.** Stays dead, gets a ticket to be dropped (§5.4).
- **Widening the `difficulty` ENUM.** `paper_variant` carries what olympiad needs, additively.
- **Adaptive difficulty for olympiad.** Rejected with a 400, not silently ignored (§9.1).
- **Figure / diagram / image questions.** Text-only generator, text-only exam room. This is what
  rules out classes 2–5 Logical Reasoning, and it is a format limit, not a backlog item.
- **Hindi olympiad banks at launch.** The schema supports it at ₹0 marginal cost; nobody has asked;
  translation is the only true per-user AI cost in the product today.
- **Biology banks in v1** (§10.1); **IOQM and NSEP Part A2 before Phase 8**; **NSEC/NSEB before the
  brochure is read**; **NSEA** (astronomy, not one of the four subjects).
- **RMO and INMO. Ever.** Proof-based and human-graded.
- **Olympiad contests or leaderboards.** The bank makes them feasible for the first time; they are
  still a separate concern, and contests already take money without delivering a paper.
- **A separate olympiad subscription plan.** Pricing is not a schema problem and should follow
  evidence of demand.
- **Classes 2–5** (§4).

---

## 14. The risk

**The one thing most likely to go wrong: a bank passes every gate and still ships wrong answer
keys, because the generator, the verifier and the human reviewer share the same blind spot.**
Olympiad geometry and combinatorics are hard for all three. A plausible-looking wrong key on a
counting problem survives Gate 2 (the model recomputes the same wrong way), survives Gate 3 (a
second model makes a correlated error on the same trap), and survives Gate 4 (a tired reviewer at
question 160 of 200 agrees with a confident-looking worked solution). Gates 1–4 reduce the error
rate; they do not bound it, and I would not claim they do.

**The signal that reveals it:** flag rate per 100 questions served, **segmented by (series, class,
section)** — not a global average, which will always look fine. A section running above roughly
**1 flag per 100 served** is a bad bank section, and the response is to **suspend that whole
section's questions and rebuild**, not to patch question by question. Correlated errors arrive in
clusters, and patching individually guarantees you are always one screenshot behind.

**A second, earlier signal, available before any student complains:** cohort mean score by section
within the same paper. A section whose mean sits far below the rest of the paper is far more often
a bad answer key than a genuinely harder section. It is a free query over `exam_attempts.answers`,
which already records `section` and `isCorrect` per question, and it fires after ~20 attempts —
well before the flags do.

**The guard I would put in on day one:** a hard cap on how far a bad bank can spread. Cap the
number of papers served from a bank that has never had a human-confirmed flag resolution at, say,
200 — after which an admin must acknowledge the section-level flag dashboard before serving
continues. It costs one counter and one check, and it turns "a wrong key reached 3,000 students"
into "a wrong key reached 200 students and then the system asked for a human."
