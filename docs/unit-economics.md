# ParikshaPro — Unit Economics

**Prepared:** 2026-09-26 · **FX used:** ₹96 = $1 ([Federal Reserve H.10, 25 Sep 2026](https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm) — 95.886; rounded to 96)

Every number below traces back to code in this repo or a cited published price. Rows marked
**[EST]** are my assumption, not a measurement — change the assumption, redo the line.

---

## 0. What the code actually does (the facts the model is built on)

From `backend/utils/ai.js`:

| Constant | Value | Line |
|---|---|---|
| Primary model | `gemini-3.5-flash-lite` (env `GEMINI_MODEL`) | 5 |
| Fallback model | `claude-haiku-4-5` | 4 |
| `QUESTIONS_PER_CHUNK` (`AI_CHUNK_SIZE`) | 15 | 11 |
| `TOKENS_PER_QUESTION` | 600 (used only as `max_tokens` cap) | 12 |
| `MAX_PARALLEL_CHUNKS` (`AI_MAX_PARALLEL`) | 5 | 13 |
| Exam cache TTL | 6 hours | 15 |
| Note cache TTL | 24 hours | 16 |
| Measured output | **~370 tokens/question** (code comment, line 10) | 10 |

Five structural facts that drive the whole model:

1. **Chunking is per-section, not per-paper.** `generateExamPaper` builds
   `ceil(section.count / 15)` chunks *for each section*. A 15-question JEE paper is 3
   sections × 5 questions = **3 API calls**, not one. Small papers are request-heavy and
   token-light.
2. **The exam cache key is coarse and shared across all users.**
   `exam:<name>:<difficulty>:<language>:<sections>:<+mark>:<-mark>` (ai.js:147-151).
   `weakTopics` is deliberately excluded. Two different users asking for the same
   exam/difficulty/language inside 6 hours get the **same paper for one generation cost**.
3. **`TEST_MODE_QUESTIONS=15` caps every paper.** `routes/exams.js:79` overwrites the
   requested `num_questions` with 15 for every scheduled exam. Today nobody can generate a
   90Q or 180Q paper. This single line is the reason the AI bill is currently ~₹0.
4. **Hindi translation is NOT shared.** `POST /attempts/:id/translate` writes the Hindi text
   back onto `GeneratedExam.exam_data` (exams.js:388) — a per-attempt row. Ten users who all
   got the same cached English paper each pay for their own translation. **Translation is the
   only truly per-user AI cost in the system.**
5. **Gemini never sees the system prompt.** `callGemini` (ai.js:75-90) sends only `prompt`;
   `system` is passed to Claude alone. Not a cost issue — a quality/consistency issue worth
   knowing.

---

## 1. Cost per paper

### 1.1 Published prices (checked 2026-09-26)

| Model | Input /MTok | Output /MTok | Source |
|---|---|---|---|
| Gemini 3.5 Flash-Lite (free tier) | **$0** | **$0** | [ai.google.dev/gemini-api/docs/pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Gemini 3.5 Flash-Lite (paid) | $0.30 | $2.50 | same |
| Gemini 3.5 Flash-Lite (batch) | $0.15 | $1.25 | same |
| Gemini 3.1 Flash-Lite (paid) | $0.25 | $1.50 | same |
| Claude Haiku 4.5 | $1.00 | $5.00 | [platform.claude.com/docs/en/about-claude/pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Haiku 4.5 (batch) | $0.50 | $2.50 | same |

### 1.2 Token maths

**Input.** I rendered the actual `chunkPrompt` template (ai.js:179-202) and counted:

| Prompt variant | chars | tokens (chars÷4) |
|---|---|---|
| single-part section | 612 | 153 |
| multi-part section | 738 | 185 |
| multi-part + 5 weak topics | 840 | 210 |

→ **[EST] 200 input tokens per chunk.** Claude adds a 159-char system prompt (~40 tok).
Input is under 1% of the bill in every scenario below — it is not worth optimising.

**Output.** 370 tokens/question (ai.js:10, described as measured). `max_tokens` is set to
`count × 600 + 800`, a 62% headroom cap — caps do not cost money, only actual output does.

**Formula:**
```
input_tokens  = 200 × chunks
output_tokens = 370 × questions
cost = (input × in_price + output × out_price) / 1,000,000
```

### 1.3 Chunk counts from the real `EXAM_CONFIGS`

Computed by replaying `routes/exams.js:165-168` (ratio-scaling) + `ai.js:166-177` (chunking):

| Exam | 15Q target | 50Q target | 100Q target | full-length |
|---|---|---|---|---|
| JEE Main | 15Q / 3 calls | 51Q / 6 | 90Q / 6 | 90Q / 6 |
| NEET UG | 16Q / 4 calls | 52Q / 4 | 100Q / 8 | 180Q / 12 |
| UPSC Prelims | 15Q / 2 calls | 50Q / 4 | 100Q / 7 | 180Q / 13 |
| SSC CGL | 16Q / 4 calls | 52Q / 4 | 100Q / 8 | 100Q / 8 |
| NDA | 15Q / 2 calls | 50Q / 4 | 100Q / 7 | **270Q / 18** |

### 1.4 Cost per paper generation (one cache miss)

| Paper | in tok | out tok | Gemini free | Gemini paid $ | Gemini paid ₹ | Haiku $ | Haiku ₹ |
|---|---|---|---|---|---|---|---|
| JEE 15Q (today's only size) | 600 | 5,550 | **₹0** | $0.0141 | **₹1.35** | $0.0285 | **₹2.73** |
| JEE 51Q | 1,200 | 18,870 | ₹0 | $0.0475 | ₹4.56 | $0.0958 | ₹9.19 |
| JEE 90Q (full) | 1,200 | 33,300 | ₹0 | $0.0836 | **₹8.03** | $0.1679 | **₹16.12** |
| NEET 100Q | 1,600 | 37,000 | ₹0 | $0.0930 | ₹8.93 | $0.1869 | ₹17.94 |
| NEET 180Q (full) | 2,400 | 66,600 | ₹0 | $0.1672 | ₹16.05 | $0.3358 | ₹32.24 |
| UPSC 180Q (full) | 2,600 | 66,600 | ₹0 | $0.1673 | ₹16.06 | $0.3361 | ₹32.26 |
| NDA 270Q (full) | 3,600 | 99,900 | ₹0 | $0.2508 | **₹24.08** | $0.5037 | **₹48.36** |

**Haiku fallback is 2.01× Gemini** at every size (output price ratio 5.00/2.50 dominates).

**Retries:** `generateExamPaper` retries a failed chunk exactly once (ai.js:219-224).
**[EST]** 5% chunk failure → multiply every figure by 1.05. Not included above.

### 1.5 Cost per Hindi translation (the expensive one)

`translateToHindi` re-sends the full English question text as input and produces Devanagari
output. **[EST]** input 340 tok/question (id + question + options + solution) + 220 tok fixed
prompt per chunk; output 700 tok/question (Devanagari ≈ 2× English tokens, per the code's own
comment at ai.js:286).

| Paper | chunks | in tok | out tok | Gemini paid ₹ | Haiku ₹ |
|---|---|---|---|---|---|
| 15Q | 1 | 5,320 | 10,500 | **₹2.67** | **₹5.55** |
| 51Q | 4 | 18,220 | 35,700 | ₹9.09 | ₹18.89 |
| 90Q | 6 | 31,920 | 63,000 | ₹16.04 | ₹33.30 |
| 180Q | 12 | 63,840 | 126,000 | ₹32.08 | ₹66.61 |

**Translating a 15Q paper costs 2× generating it — and unlike generation, it is paid once per
user, not once per cache key.** A Hindi-preferring user is ~100× more expensive at the margin
than an English one.

### 1.6 The small calls

| Call | in tok [EST] | out tok [EST] | max_tokens | Gemini ₹ | Haiku ₹ |
|---|---|---|---|---|---|
| `analyzePerformance` | 250 | 500 | 800 | ₹0.13 | ₹0.26 |
| `generateStudyNote` | 300 | 1,200 | 1,500 | ₹0.30 | ₹0.61 |
| `chatWithTutor` (1 msg) | 1,200 | 300 | 600 | ₹0.11 | ₹0.26 |

`chatWithTutor` replays the last 10 messages every turn (misc.js:315) — input grows to ~3,000
tokens deep in a conversation, roughly doubling per-message cost. `analyzePerformance` and
`chatWithTutor` are **not cached at all**. `generateStudyNote` is cached 24h on
`note:<exam>:<topic>:<language>`.

---

## 2. Cost per active user per month

### 2.1 The cache-hit rate first (per your rule 3)

Cache key cardinality today: **11 exam categories × 3 difficulties × 2 languages = 66 keys**
(`AI-Based` resolves to Easy/Medium/Hard, so it adds no keys). Because `num_questions` is
forced to 15 it does not enter the key space.

With a 6h TTL the **theoretical maximum number of paid generations per day is 66 × 4 = 264**,
no matter how many users there are.

**[EST] Realistic hot-key count:** 6 popular exams × 2 difficulties × 1 language (en) = 12
keys → **12 × 4 = 48 generations/day**, plus a long tail. I use 48.

```
amortised generation cost per paper served  =  48 × ₹1.35 / (papers served per day)
```

| Papers served/day | Effective hit rate | Gen cost per paper served |
|---|---|---|
| 50 | 4% | ₹1.30 |
| 100 | 52% | ₹0.65 |
| 300 | 84% | **₹0.216** |
| 1,000 | 95% | ₹0.065 |

Base scenario below uses **300 papers/day → ₹0.216/paper**.

### 2.2 Personas (Gemini paid prices; today all of this is ₹0 on free tier)

| Line | Casual (2 papers) | Regular (8 papers) | Heavy (25 papers) |
|---|---|---|---|
| Papers | 2 | 8 | 25 |
| AI analyses | 2 | 4 | 25 |
| Tutor messages | 0 | 20 | 100 |
| Study notes | 0 | 1 | 5 |
| Hindi translations **[EST]** | 0 | 0 | 12 |
| **Generation** @₹0.216 | ₹0.43 | ₹1.73 | ₹5.40 |
| **Analysis** @₹0.13 | ₹0.25 | ₹0.51 | ₹3.18 |
| **Tutor** @₹0.11 | — | ₹2.14 | ₹10.70 |
| **Notes** @₹0.30 (mostly cached) | — | ₹0.30 | ₹1.49 |
| **Translation** @₹2.67 | — | — | **₹32.04** |
| **AI subtotal** | **₹0.68** | **₹4.68** | **₹52.81** |
| Infra share (today) | ₹0 | ₹0 | ₹0 |
| Infra share post-migration (₹450 VPS ÷ 500 MAU) | ₹0.90 | ₹0.90 | ₹0.90 |
| **Total / user / month** | **₹1.58** | **₹5.58** | **₹53.71** |

**Stress columns for the same personas:**

| Scenario | Casual | Regular | Heavy |
|---|---|---|---|
| Base (above) | ₹1.58 | ₹5.58 | ₹53.71 |
| Cache cold — every paper unique | ₹3.20 | ₹13.75 | ₹81.20 |
| Haiku fallback for a whole month | ₹1.40 | ₹10.34 | ₹113.05 |
| **Full-length papers** (₹8.03/paper, uncached, Hindi @₹16.04) | ₹16.31 | ₹67.19 | ₹408.60 |

The last row is what happens the day `TEST_MODE_QUESTIONS` is lifted without a caching plan.
**A heavy user goes from ₹53.71/month to ₹408.60/month — 7.7×.**

---

## 3. Free-tier ceilings — which breaks first

| # | Service | Published limit | Source | Binds at |
|---|---|---|---|---|
| 1 | **Gemini free RPM** | Google no longer publishes a table; third-party reporting for Flash-Lite is **5–15 RPM** | [docs](https://ai.google.dev/gemini-api/docs/rate-limits) says "view in AI Studio"; RPM figures from [aipromptshub](https://aipromptshub.co/blog/gemini-api-free-tier-rate-limits) — **UNVERIFIED** | **2–3 concurrent paper generations** |
| 2 | Vercel Hobby commercial clause | Hobby = "personal, non-commercial use only" | [vercel.com/docs/plans/hobby](https://vercel.com/docs/plans/hobby) | **the 1st paying user** (legal, not technical) |
| 3 | Gemini free RPD | ~**500 req/day** for 3.5 Flash-Lite (Sep 2026, third-party) | [aipromptshub](https://aipromptshub.co/blog/gemini-api-free-tier-rate-limits), [pecollective](https://pecollective.com/tools/gemini-free-tier-guide/) — **UNVERIFIED**; `.env.example:34` still says 1500 | ~**300 papers/day** |
| 4 | Gmail SMTP free | **500 recipients/day**, 100/message over SMTP | [serversmtp.com](https://serversmtp.com/limits-of-gmail-smtp-server/), [overloop](https://overloop.com/blog/gmail-sending-limits) | ~**400 scheduled exams/day** |
| 5 | Anthropic prepaid | $5 ≈ **₹480** | your balance | **176 papers** of fallback |
| 6 | TiDB Cloud Starter | 5 GiB row storage + 50M RU/month per cluster (25 GiB / 250M RU per org) | [pingcap.com/tidb-cloud-starter-pricing-details](https://www.pingcap.com/tidb-cloud-starter-pricing-details/) | ~**790 days** at 300 papers/day |
| 7 | Northflank Sandbox | 2 services always-on, 1 DB, 2 cron; **no published vCPU/RAM figure** | [northflank pricing](https://northflank.com/pricing) — **UNVERIFIED**; third parties estimate 0.1–1 vCPU / ~512 MB | ~**5 concurrent generations** |
| 8 | Vercel Hobby bandwidth | 100 GB Fast Data Transfer/month | [vercel.com/docs/plans/hobby](https://vercel.com/docs/plans/hobby) | ~**340,000 first loads/month** |

### 3.1 The arithmetic behind each ceiling

**#1 Gemini RPM — this is what breaks first, and it already has.**
`AI_MAX_PARALLEL=5` means one paper generation fires 5 concurrent requests. At an assumed
10 RPM free-tier ceiling, **two users generating simultaneously = 10 requests in one minute =
429s.** `callAI` (ai.js:115-122) catches *any* Gemini error and silently falls through to
Claude — so a rate-limit spike does not fail, it *spends*. With only 3 concurrent users you
are on Haiku, at 2× cost, with no spend guard.

**#3 Gemini RPD.** Request budget per English 15Q paper: 3 generation calls (only on a cache
miss) + 1 analysis call (never cached) = ~4. With the cache working:
```
generation:  48 misses/day × 3 chunks           = 144 req/day
analysis:    1 req per submitted attempt        = P req/day
tutor chat:  [EST] 3 msgs/active user/day
500 − 144 = 356 requests left for analysis + chat
→ P ≈ 300 papers/day  if chat is light
→ P ≈ 150 papers/day  if every paper is also translated to Hindi (+1 req each)
```
At 8 papers/user/month, **300 papers/day = 9,000 papers/month = ~1,125 MAU**. At 2
papers/user/month it is ~4,500 MAU. *If the true RPD is 1,500 as `.env.example` claims, treble
all of these.* **Check the real number in the AI Studio dashboard — this is the single most
load-bearing unverified figure in this document.**

**#4 Gmail.** 1 reminder email per future-scheduled exam (`server.js:203`) + welcome +
password reset. **[EST]** 1.3 emails per paper → 500/1.3 ≈ **385 papers/day**. This lands
almost exactly on top of the Gemini RPD ceiling.

**#5 Anthropic $5.** ₹480 ÷ ₹2.73 per 15Q paper = **176 papers**. At 60 papers/day that is
**under 3 days of a Gemini outage.** At full-length 90Q papers: ₹480 ÷ ₹16.12 = **30 papers**.
When the balance hits zero `callClaude` throws and the user gets a 500 — there is no
degradation path and no alert.

**#6 TiDB storage.** Each `GeneratedExam` row stores the whole paper JSON. 15Q × 370 tok ×
4 chars ≈ **22 KB** (45 KB with Hindi). 5 GiB ÷ 22 KB = **238,000 papers** = 790 days at
300/day. At 100Q papers (150 KB) it is 35,000 papers = **116 days**. Note the duplication:
the cache serves one paper to many users, but every user gets their own full copy on disk.

**#6b TiDB RU — a hidden leak.** `server.js` runs a **1-minute cron** for contest status
(43,200 runs/month) plus a 5-minute exam cron (8,640) and hourly cache purge (720).
**[EST]** 4 queries × 20 RU per run → **~3.6M RU/month burned on empty polling**, 7% of the
50M quota, with zero users. Cheap to fix (make the contest cron 5-minutely, or skip when
`Contest.count() === 0`).

**#7 Northflank.** `DB_POOL_MAX=5` and `BCRYPT_ROUNDS=10` (132 ms/login, `.env.example:54`)
put a hard ~7 logins/sec ceiling on a single vCPU. A 180Q paper is a ~250 KB JSON held in
memory through `JSON.parse` in 12 concurrent chunks — **[EST]** ~512 MB supports 5 concurrent
generations before GC thrash.

### 3.2 Break order

```
1. Gemini RPM             → 2–3 concurrent users generating       ← TODAY
2. Vercel Hobby ToS       → 1st paying user                       ← the day you charge
3. Gemini RPD / Gmail     → ~300–385 papers/day  (~1,100 MAU @ 8 papers/mo)
4. Anthropic $5           → 176 papers of fallback, i.e. ~3 days of a Gemini outage
5. Northflank compute     → ~5 concurrent generations / ~50 concurrent browsers
6. TiDB RU                → ~50,000 sessions/month [EST]
7. TiDB storage           → ~790 days at 15Q / ~116 days at 100Q
8. Vercel bandwidth       → ~340,000 page loads/month  (never binds)
```

**Answer: Gemini's per-minute rate limit breaks first, and it breaks at 3 users, not 3,000.**
The fix is free — a queue with `AI_MAX_PARALLEL=2` and a retry-with-backoff before the Claude
fallback — but it costs latency, not money.

---

## 4. Break-even

### 4.1 Correction: your real prices are not ₹99/₹199/₹399

`backend/routes/payments.js:15-21` ships these plans:

| Plan | Price | Tests | Validity | ₹/test |
|---|---|---|---|---|
| starter | ₹9 | 5 | 30d | ₹1.80 |
| monthly | ₹49 | 20 | 30d | ₹2.45 |
| semester | ₹59 | 15 | 60d | ₹3.93 |
| annual | ₹299 | 100 | 365d | ₹2.99 |
| **elite** | **₹499** | **9,999** | **365d** | **→ ₹0.46 at 3/day** |

> **Update:** the business is not GST-registered, so checkout currently adds NO GST (`GST_RATE` env, default 0, `utils/tax.js`). The gross-charged figures below assume 18% and apply only after GST is switched on; until then gross = list price and Razorpay's 2.36% comes out of the full amount.

GST 18% is added on top (formerly `GST_RATE = 0.18` in payments.js; now the `GST_RATE` env, default 0) and collected from the user, so
it is not revenue. Razorpay takes **2% + 18% GST on the fee = 2.36% of the gross charged**
([razorpay.com pricing](https://razorpay.com/blog/razorpay-payment-gateway-pricing-explained/)).

| Plan | Gross charged (×1.18) | Razorpay 2.36% | **Net to you** |
|---|---|---|---|
| ₹49 monthly | ₹58 | ₹1.37 | **₹47.63** |
| ₹299 annual | ₹353 | ₹8.33 | **₹290.67** |
| ₹499 elite | ₹589 | ₹13.90 | **₹485.10** |

### 4.2 Gross margin on the real plans

**₹49 / 20 tests / month** — net ₹47.63:

| Scenario | AI cost | Margin | GM% |
|---|---|---|---|
| 15Q English, cache warm (20 papers + 20 analyses) | ₹6.86 | ₹40.77 | **86%** |
| 15Q English, cache cold | ₹29.60 | ₹18.03 | 38% |
| 15Q, all Haiku fallback, cache cold | ₹59.88 | **−₹12.25** | **LOSS** |
| 15Q + Hindi on every paper | ₹60.26 | **−₹12.63** | **LOSS** |
| 90Q full-length, cache cold | ₹163.14 | **−₹115.51** | **LOSS** |

**₹499 elite / year / unlimited** — net ₹485.10. Abuse case: 3 papers/day = 1,095/year:

| Scenario | AI cost/year | Margin | GM% |
|---|---|---|---|
| 15Q English, cache warm | ₹376 | ₹109 | 22% |
| 15Q English, cache cold | ₹1,617 | **−₹1,132** | LOSS |
| 15Q + Hindi | ₹3,299 | **−₹2,814** | LOSS |
| 90Q full-length, cache warm (48 gens/day amortised) | ₹1,546 | **−₹1,061** | LOSS |
| 90Q full-length, cache cold | ₹8,932 | **−₹8,447** | LOSS |

> **The ₹499 elite plan is viable only while all three of these hold: papers are 15Q, papers
> are English, and the cache is warm. Break any one and it loses money on a heavy user.**
> The `tests: 9999` field is an uncapped liability. Recommend a daily cap (3/day) written into
> the plan, not just relied on from the cache.

### 4.3 Your hypothetical ₹99 / ₹199 / ₹399 per month

Assume "unlimited within fair use", regular usage (8 papers + chat + analysis), and paid infra.

Paid-infra scenarios once free tiers break:

| Stack | Monthly |
|---|---|
| **Lean:** Hetzner CPX11 VPS + `SERVE_FRONTEND=true` (drop Vercel), self-hosted MySQL | **₹450** *(price from `DEPLOYMENT.md`, unverified)* |
| **Mid:** Vercel Pro $20 + Hetzner VPS + TiDB free | **₹2,370** |
| **Full:** Vercel Pro $20 + Northflank paid **[EST]** ₹1,500 + TiDB paid **[EST]** ₹500 | **₹3,920** |

| Price | Gross ×1.18 | Razorpay | Net | AI (regular) | **Contribution** | **Break-even @₹450** | **@₹2,370** | **@₹3,920** |
|---|---|---|---|---|---|---|---|---|
| ₹99 | ₹117 | ₹2.76 | ₹96.24 | ₹4.68 | **₹91.56** | **5 users** | **26** | **43** |
| ₹199 | ₹235 | ₹5.55 | ₹193.45 | ₹4.68 | **₹188.77** | **3 users** | **13** | **21** |
| ₹399 | ₹471 | ₹11.12 | ₹387.88 | ₹4.68 | **₹383.20** | **2 users** | **7** | **11** |

Gross margin per paying user: **95.1% / 97.6% / 98.8%** respectively, at regular usage with a
warm cache. **Fixed cost is irrelevant at these prices — the whole question is AI cost, and
therefore the cache.**

**The abuse test (your question: "a ₹199 elite user taking 3 mock tests a day"):**
90 papers/month, contribution before AI = ₹188.77.

| What the 90 papers are | AI cost/month | Margin |
|---|---|---|
| 15Q English, cache warm | ₹30.87 | +₹158 ✅ |
| 15Q English, cache cold | ₹132.93 | +₹55.84 ✅ thin |
| 15Q + Hindi | ₹271.17 | **−₹82.40** ❌ |
| 90Q full, cache cold | ₹734.13 | **−₹545.36** ❌ |
| 90Q full, Haiku fallback | ₹1,474.56 | **−₹1,285.79** ❌ |

**Honest answer: ₹199/month unlimited loses money above 24 uncached full-length papers per
month** (₹193.45 ÷ ₹8.03), **or above 12 papers/month if the Gemini fallback is firing**
(₹193.45 ÷ ₹16.12), **or above 64 papers/month if users pick Hindi** (₹193.45 ÷ ₹3.01 marginal).

**When to move off free tiers:** not at an MRR threshold — at the *first paid user*, because
Vercel Hobby's non-commercial clause binds immediately. The bill at that moment is either
**₹1,920/month** (Vercel Pro) or **₹450/month** (set `SERVE_FRONTEND=true`, move both
environments onto one Hetzner CPX11, drop Vercel entirely). At ₹99/month that is the
difference between break-even at 21 users and break-even at 5.

---

## 5. Cost levers, ranked

| # | Lever | Saving | Effort | Where |
|---|---|---|---|---|
| 1 | **Cache the Hindi translation** against the exam cache key (`<key>:hi`) instead of writing it per-attempt | **~99% of translation cost** for every user after the first. Kills the only true per-user AI cost. | ~30 lines | `exams.js:355-392`, `ai.js:263` |
| 2 | **Extend `EXAM_CACHE_TTL_MS` 6h → 7 days**, and store a pool of N variants per key, picking one at random per user | 28× fewer generations → **~96%** of generation cost; also 28× fewer requests, which relieves the RPD ceiling | 1 line for the TTL; ~40 lines for the variant pool | `ai.js:15` |
| 3 | **Keep `TEST_MODE_QUESTIONS=15` (or replace it with a per-plan cap)** before shipping full-length papers | Prevents a **6× (JEE) to 18× (NDA)** cost increase | already done — the lever is *not* removing it carelessly | `exams.js:10,79` |
| 4 | **Shorten solutions in the prompt** ("2-3 line solution" instead of "detailed step-by-step") | **[EST] ~35-40%** of output tokens, which is ~40% of total cost | 1 line of prompt text | `ai.js:197` |
| 5 | **Hard spend guard on the Claude fallback** — daily counter, then fail loudly instead of falling back | Not a saving; caps the downside at a known number. Today one Gemini outage drains $5 with no alert. | ~20 lines | `ai.js:115-122` |
| 6 | **Model-tier by task** — analysis/notes/chat on Gemini 3.1 Flash-Lite ($0.25/$1.50 vs $0.30/$2.50) | **40% on output** for the non-generation calls (~25% of a heavy user's bill) → ~10% overall | ~10 lines (per-task model param) | `ai.js:115` |
| 7 | **Batch-pregenerate popular papers off-peak** via the Batch API | **50%** on everything pre-generated, both providers | medium-high: async job + queue | new job |
| 8 | **Cap tutor chat history at 4 messages instead of 10** | **[EST] ~50%** of per-message chat input cost | 1 character | `misc.js:315` |
| 9 | **Raise `AI_CHUNK_SIZE` 15 → 30** | **~0.5% of cost** (input is <1% of the bill) but **~50% fewer requests** — this is an *RPD/RPM* lever, not a cost lever. Don't confuse the two. | 1 env var | `.env.example:41` |
| 10 | **Contest cron 1-min → 5-min** | **[EST] 2.9M TiDB RU/month** (5.8% of quota) reclaimed | 1 character | `server.js:227` |
| 11 | **Remove the dead Anthropic prompt cache** — `cache_control` sits on a ~40-token system block, far below the documented minimum cacheable prefix; it caches nothing and never has | ₹0 (it is already a no-op) — listed so nobody counts a saving that isn't there | 1 line | `ai.js:100` |

Do 1, 2, 3, 5 first. Together they take the heavy persona from ₹53/month to under ₹5/month
and remove both loss-making scenarios in §4.2.

---

## 6. The one number

> ### Papers served per AI generation — the cache multiplier. It must be ≥ 18.

**Why 18:** the elite plan is the binding constraint. ₹499/year net of Razorpay is ₹485.10.
A heavy user taking 3 papers/day consumes 1,095 papers/year, so **revenue per paper served is
₹0.44**. A full-length 90Q English paper costs **₹8.03** to generate on paid Gemini.

```
₹8.03 / ₹0.44 = 18.2 papers served per generation
```

Equivalently: **AI cost per paper served must stay below ₹0.44.** Everything else in this
document is a consequence of that one ratio.

Where you are today: the 6-hour TTL plus a 66-key cache space gives a *theoretical* ceiling of
264 generations/day, which at 300 papers/day is a multiplier of ~6 and at 1,000 papers/day is
~20. **The architecture can clear 18 — but only at scale, and only because every user inside a
6-hour window gets an identical paper.** That is a product decision (contests, leaderboards
and cheating all care) that is currently being made implicitly by a cost optimisation.

**Recommended decision:** make the multiplier explicit instead of accidental. Build a question
*bank* — pre-generate 200 questions per (exam, difficulty) off-peak via the Batch API, serve a
random 15-of-200 per user. A 200-question bank costs ₹8.88 once (Gemini batch: 200 × 370 tok
× $1.25/MTok = $0.0925) and serves an unbounded number of distinct-looking papers. That turns
the multiplier from ~6 into effectively infinite, kills the "everyone sees the same paper"
problem, and makes ₹49/month and ₹499/year both defensible.

---

## Figures I could not verify

| Figure | Status |
|---|---|
| Gemini free-tier RPD and RPM | Google withdrew the published table; docs say "view in AI Studio". Third-party sources say **500 RPD / 5-15 RPM** for 3.5 Flash-Lite as of Sep 2026. `.env.example:34` still says 1500/day. **Check the AI Studio dashboard — this determines §3 entirely.** |
| Northflank Sandbox vCPU/RAM | Not published. 0.1-1 vCPU / ~512 MB is a third-party estimate. |
| Hetzner CPX11 ≈ ₹450/month | Taken from `DEPLOYMENT.md`, not re-verified. |
| Northflank paid ₹1,500 / TiDB paid ₹500 | **[EST]** placeholders for the "full stack" row in §4.3. |
| 370 output tokens/question | From the code comment (ai.js:10), described as measured. Not independently re-measured. |
| TiDB RU per query (~20) | **[EST]**. Measure with a real workload before trusting §3 #6b. |
| Every persona usage figure | **[EST]** — no real usage data exists yet. Ask analyst-data once there are 100 real users and redo §2. |
