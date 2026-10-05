# ParikshaPro — Growth Plan

Written 2026-09-26. Pre-launch, solo founder, zero ad budget, Razorpay on TEST keys.

Everything below is grounded in the code as of commit `4af7f62`. Prices and market facts are
cited with URLs and dates. Anything I could not verify is labelled **[estimate]** or
**[unverified]** — do not treat those as research.

---

## 0. Top 3 moves, ranked

### 1. Stop generating papers. Generate a question bank.

**Why.** This is the single decision that determines whether any price point works.

Today `backend/utils/ai.js` generates a whole paper per request and caches the finished paper
under a key built from exam + difficulty + language + section shape + marking scheme
(`ai.js:147-151`). The comment on line 146 is explicit: *"weak topics are excluded — they affect
focus but not the structural cache key."*

Two consequences, both load-bearing:

- **The personalization does not exist on a cache hit.** `exams.js:157-166` carefully computes
  `weakTopics` from the user's past wrong answers, then `generateExamPaper` throws it away
  whenever a cached paper is available. For six hours, every user picking "SSC CGL / Medium / en"
  gets a byte-identical paper. The product's entire claimed wedge is switched off by its own
  cost-control mechanism.
- **On a cache miss the marginal cost is real.** `TOKENS_PER_QUESTION = 600` (`ai.js:12`). A full
  SSC CGL paper is 100 questions, so roughly 60,000 output tokens. Gemini 3.1 Flash-Lite is
  $0.25/M input and $1.50/M output ([pricepertoken, Sep 2026](https://pricepertoken.com/pricing-page/model/google-gemini-3.1-flash-lite-preview)).
  That is ~$0.09, **about ₹8 per paper** at ₹88/USD. The Claude Haiku fallback (`ai.js:4`) costs
  several times that per output token — verify the exact multiple before you rely on it
  **[unverified]**.

  Note: `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite` (`ai.js:5`). The model I could find
  priced is `gemini-3.1-flash-lite`. Confirm the ID you ship actually resolves, or every
  generation silently falls through to the expensive Claude path.

The fix is architectural, not a price change. Use the LLM offline, on cron, to fill a
**question bank** keyed by exam / subject / topic / difficulty. Assemble papers by *sampling*
from the bank. No LLM call in the request path at all.

What that buys you:

| | Today (paper generation) | Question bank |
|---|---|---|
| Marginal cost per mock | ~₹8, or ₹0 with an identical paper | ~₹0, always |
| Personalization | Off whenever cache hits | Real — sample by the user's weak topics |
| Same paper twice | Guaranteed within 6h | Never (sample without replacement per user) |
| Latency | One LLM round-trip, chunked | Database query |
| QA | Impossible — nobody sees the paper before the student | Possible — review the bank once, serve it a thousand times |

Bank build cost: at ₹8 per 100 questions generated, a 5,000-question bank is **₹400 per exam**.
Three exams: ₹1,200, one time. That is the whole capital requirement for the unit economics to
work, and it is affordable today.

**This week:** add a `Question` model (exam, subject, topic, difficulty, stem, options,
answer, solution, language, `review_status`) and a cron that generates 200 questions/night for
one exam. Keep `generateExamPaper` as the fallback path. Do not change pricing until the bank
exists for at least one exam.

**Expected outcome:** AI COGS per active user per month drops from an unbounded ~₹8×N to under
₹5, and "unlimited" becomes a truthful, profitable word.

**How we'll know it failed:** after 2,000 generated questions, the duplicate rate across the bank
is above 15%, or manual review of a 50-question sample finds more than 2 wrong answer keys. Either
means the LLM cannot carry content production for this exam and you need to buy or licence PYQs.

### 2. Pick banking + SSC. Not JEE/NEET.

**Why.** Four reasons, in order of weight:

- **Mocks *are* the preparation.** IBPS Clerk Prelims is 100 objective questions in 60 minutes;
  SSC CGL Tier 1 is 100 in 60 (your own `EXAM_CONFIGS` in `exams.js:22-24` has this right). The
  entire skill is speed and accuracy under a clock. For JEE/NEET, mocks are an accessory to a
  ₹5,000-₹12,000 coaching batch the student already bought
  ([PW fees, 2026](https://collegeoption.in/physics-wallah-fees-structure-2026-complete-online-offline-price-breakdown/)).
  In banking/SSC, the mock *is* the product being bought.
- **Content risk is far lower.** Quant, reasoning and English comprehension are the categories an
  LLM generates most reliably. A wrong answer key in NEET Biology or JEE Advanced Physics is
  instantly visible to a well-coached student and gets screenshotted into the exact Telegram
  groups you are recruiting from. Start where you are least likely to be publicly wrong.
- **The aspirant holds their own UPI.** Bank/SSC aspirants are graduates aged 21-28. A ₹149
  decision is theirs. A Class 11 JEE student needs a parent, which roughly halves conversion
  **[estimate]**.
- **The calendar is peaking right now.** IBPS Clerk Prelims 10-11 Oct 2026; IBPS RRB Officer
  Scale I Prelims 21-22 Nov 2026; RRB Office Assistant Prelims 6/12/13 Dec 2026; Clerk Mains
  27 Dec 2026 ([IBPS Calendar 2026-27, released 16 Jan 2026](https://www.careerpower.in/ibps-calendar.html)).
  SSC CGL 2026 drew **28 lakh+ applications against 12,256 vacancies**
  ([CareerPower, 2026](https://www.careerpower.in/blog/over-28-lakh-applicants-applied-for-ssc-cgl-2026-exam-online-form-re-opened);
  [Sakshi Education, 2026](https://education.sakshi.com/en/cgl/education-news/ssc-cgl-2026-update-30-lakhs-applications-safe-score-and-preparation-strategy-196354)).

**The honest cost of this choice:** banking/SSC is precisely where the incumbents are strongest
and where free mocks are most abundant. ixamBee gives away unlimited free mocks with unlimited
re-attempts ([ixamBee](https://www.ixambee.com/free-mock-tests)). You will not win on "we have
mocks." You win on "this paper is built from the twelve questions you got wrong last Sunday."

**This week:** cut the exam list shown at signup to IBPS Clerk, IBPS RRB Office Assistant and
SSC CGL. Leave the other seven configs in `EXAM_CONFIGS` but hide them in the UI. A ten-exam
menu from an unknown brand reads as unserious.

**Expected outcome:** one exam's question bank is deep enough to be genuinely non-repeating
within 3 weeks instead of thin across ten.

**How we'll know it failed:** by week 6, fewer than 30% of signups have picked one of the three
exams — meaning demand is actually coming from somewhere else and you should follow it.

### 3. Close the launch blockers before a single public user arrives.

There are four in the payments path alone, and one of them gives away paid plans for free.
Details in §6. Do not run any acquisition until these are shut.

---

## 1. Competitive landscape

All prices are list prices observed on the dates shown. This category discounts constantly —
whatever you see today is not what a student pays next week.

| Player | Price (₹) | Mock offering | Where they're weak |
|---|---|---|---|
| **Testbook** | **₹749/yr** (from ₹1,199, 38% off), renews ₹749 — [testbook.com/pass, fetched 26 Sep 2026](https://testbook.com/pass). Third-party sources report ₹263-₹439/yr with coupons ([IndiaFreeStuff](https://www.indiafreestuff.in/testbook-lifetime-3-year-pass--rs-100-cashback-rs-499-testbook); [Swadeshi Apps](https://swadeshiapps.com/education/testbook)) | "150,000+ mock tests" with re-attempt, 30,000+ PYQs, Rankers Test Series, 10,000+ notes, 1,000+ exams. Previously four tiers (Pass / Pass Pro / Pro Max / Elite) now **merged into one flat Pass** | Billing is the recurring complaint: duplicate ₹349 charges, ₹599 debited twice via Paytm, ₹299 taken after cancellation ([PissedConsumer, Aug 2026](https://testbook.pissedconsumer.com/review.html)); app freezes and mid-test redirects to home ([PissedConsumer](https://testbook.pissedconsumer.com/complaints/RT-P.html)). 2.0★ on PissedConsumer across 76 reviews vs 4.34★ aggregate ([CoachCompare](https://coachcompare.in/testbook-review)) — the gap is the story. Library is vast but **static**: finish the relevant mocks and there is nothing new |
| **Adda247** | Bank Maha Pack ₹2,975 (Hinglish) / ₹3,570 (bilingual) / ₹5,356 premium, all shown at 75% off ([adda247.com](https://www.adda247.com/product-onlineliveclasses/3937/bank-maha-pack-ibps-sbi-rrb)). Bank subscription "Monthly Saver" from **₹299/month** ([adda247.com](https://www.adda247.com/product-onlineliveclasses/104716/bank-subscription-pack)) | 115k+ live classes, 40k+ mock tests, 66k+ videos, 6k+ ebooks | **All purchases final and non-refundable** by stated policy ([adda247.com/refund.html](https://www.adda247.com/refund.html)). 1.8★ / 55 reviews, 76% unfavourable; rude support, unresolved refunds, expired course access ([PissedConsumer](https://adda247.pissedconsumer.com/review.html)). Bundled — you cannot buy just mocks |
| **Oliveboard** | Subscription "starts at ₹499" with up to 70% off cited by coupon aggregators ([GrabOn, Sep 2026](https://www.grabon.in/oliveboard-coupons/)). **Not verified on Oliveboard's own site** — treat as indicative | 1,000+ banking mocks, 90 sectional, 90 topic tests, 12-month validity | Banking/insurance-focused; thin outside it. Interface is dated **[my inference from their public pages, not a user complaint I verified]** |
| **PhysicsWallah** | Online JEE batches ~₹2,000-₹5,000; NEET from ₹1,999 (Basic), ₹5,200-₹7,200 (Infinity), ₹10,500-₹12,000 (Pro) ([CollegeOption, 2026](https://collegeoption.in/physics-wallah-fees-structure-2026-complete-online-offline-price-breakdown/); [TheCareerBuddy, 2026](https://thecareerbuddy.in/physics-wallah-review-2026-courses-fees-pw-vidyapeeth-discounts/)) | Video-first; tests bundled into batches | Sells teaching, not testing. Barely competes with a pure mock product — and is the reason JEE/NEET students have no budget left |
| **Unacademy** | Plus ~₹2,083/mo, Iconic ~₹3,194/mo; CAT Plus from ₹1,367/mo, Iconic ₹2,500/mo ([MyEngineeringBuddy, 2026](https://www.myengineeringbuddy.com/blog/unacademy-reviews-alternatives-pricing-offerings/)) | Live classes + test series bundled | 10-20x your price band. Not a competitor — a different market |
| **Gradeup / BYJU'S Exam Prep** | **Could not verify a current price.** BYJU'S financial distress has been widely reported; do not assume this product is actively sold | — | Effectively out of the fight **[inference]** |
| **Embibe** | **Could not verify current consumer pricing** — do not invent one | AI-personalized "Achieve" journeys | Reliance-backed with deep pockets; the one player whose *stated* positioning overlaps yours. Watch it |
| **Smartkeeda / Testzone** | Test packs from **₹499** ([testzone.smartkeeda.com/pricing](https://testzone.smartkeeda.com/pricing)) | Bank/SSC/railway test series | Small, no brand — your realistic direct comparison |
| **ixamBee** | **Free** — no fee to attempt or re-attempt any test ([ixambee.com](https://www.ixambee.com/free-mock-tests)) | Free mocks across bank, SSC, RBI, SEBI | **This is your real pricing pressure**, not Testbook. It sets the market price of a generic mock at zero |
| **PracticeMock** | Free + paid tiers; **paid price not visible on the pages I reached** ([practicemock.com](https://www.practicemock.com/ssc-cgl-test-series/)) | Full-length + sectional + topic + speed tests, All-India ranking, bilingual | Mid-size, competent, low brand pull |

**The three gaps worth acting on:**

1. **Billing trust is the loudest complaint across both market leaders** — duplicate debits,
   post-cancellation charges, non-refundable policies, slow support. This is unusual: normally the
   complaints are about content. A transparent, actually-honoured refund policy and no auto-renew
   trap is a real differentiator here, and it costs you nothing to build.
2. **Every library is finite and static.** "150,000+ mock tests" across 1,000+ exams is maybe
   40-80 relevant to one IBPS Clerk aspirant. Serious aspirants exhaust the relevant set 6-8 weeks
   before the exam and then re-attempt papers whose answers they remember **[estimate, from the
   shape of the offering — I did not find a user study]**.
3. **Nobody in the ₹99-499 band sells adaptivity.** Testbook's "Rankers Test Series" is curated,
   not personalized. Embibe claims personalization but at a different price and scale.

---

## 2. Positioning

ParikshaPro is not a test series; it is a practice partner that never runs out and never repeats.
Every incumbent sells a **fixed library written months ago** — Testbook's 150,000 mocks, Adda247's
40,000 — and the aspirant's actual experience eight weeks before the exam is "I've done all the
relevant ones and I'm re-attempting papers whose answers I remember." ParikshaPro's user-facing
promise is one sentence: *"Every paper is built from the questions you got wrong last week, and you
will never see the same paper twice."* AI is how that is delivered cheaply, but the student should
never be sold "AI-generated questions" — to an aspirant that phrase reads as *machine-written,
therefore possibly wrong*, which is a liability, not a feature. Sell the outcome (a paper aimed at
your weak topics, ready in 30 seconds, at 1 a.m., for the exam that is 43 days away) and keep the
mechanism in the background. **First segment: IBPS Clerk / IBPS RRB Office Assistant / SSC CGL
Tier 1** — because for these exams the mock *is* the preparation rather than an accessory to a
coaching batch, because quant/reasoning/English are the categories an LLM gets right most
reliably, because the aspirant is a graduate paying with their own UPI, and because the exam
calendar peaks between October and January 2026-27, which is the window you are standing in.

---

## 3. Pricing

### What is in the code today

`backend/routes/payments.js:15-21`:

```js
const PLANS = {
  starter:  { tests: 5,   validity_days: 30,   price: 9,   name: 'Starter Pack' },
  monthly:  { tests: 20,  validity_days: 30,   price: 49,  name: 'Monthly Pro' },
  semester: { tests: 15,  validity_days: 60,   price: 59,  name: 'Semester Pack' },
  annual:   { tests: 100, validity_days: 365,  price: 299, name: 'Annual Pro' },
  elite:    { tests: 9999,validity_days: 365,  price: 499, name: 'All India Elite' },
};
const GST_RATE = 0.18; // historical: now the GST_RATE env, default 0 (utils/tax.js)
```

Free tier: `tests_remaining` defaults to **5** (`models/index.js:15`), `contest_credits` 1, and a
referral signup gets 7 instead of 5 (`auth.js:49`). The frontend mirrors all five plans in
`PLAN_DISPLAY` (`frontend/src/pages/index.jsx:1109-1172`).

### What is wrong with it

1. **The ladder is incoherent.** Semester (₹59 / 15 tests / 60 days) is strictly worse value per
   test than Monthly (₹49 / 20 tests / 30 days) — ₹3.93 vs ₹2.45 per test. Yet `PLAN_RANK`
   (`index.jsx:1174`) ranks semester *above* monthly, so the UI calls the worse deal an "upgrade."
   A student who does the arithmetic loses trust in the whole page.
2. **₹299/year for 100 tests is ₹2.99 per test, below the ~₹8 AI cost of a full paper.** Every
   cache miss on that plan loses money. It only survives because of the 6-hour shared-paper cache,
   i.e. because the product is *not* doing what it claims.
3. **₹499/year unlimited is unbounded downside.** A serious SSC aspirant doing one mock a day for
   the final 100 days is ~₹800 of AI against ₹499 of revenue, before Razorpay fees. The plan is
   sold to exactly the users who will cost the most.
4. **₹9 is not a price, it is a support ticket.** After 18% GST it charges ₹11; after Razorpay
   fees you net roughly ₹8.5. It also anchors the entire product as near-free, which in Indian
   exam prep signals low quality.
5. **Five plans, zero users.** You have no data to justify segmentation. Five options on a pricing
   page from an unknown brand is decision paralysis.
6. **No recurring revenue.** Every plan is a one-shot quota purchase. ARPU on the ₹299 annual is
   ₹25/month with no renewal moment, no churn signal, no expansion path.
7. **You are anchored 60% below Testbook's ₹749 for no strategic reason.** Cheaper than the leader
   is right. *Five times* cheaper reads as a toy.

### Recommended structure

Ship this **after** the question bank exists (Move 1). Until then the unlimited tiers are unsafe.

| Tier | Price (inclusive of tax) | What you get |
|---|---|---|
| **Free** | ₹0 | **Unlimited Daily All-India Mock** (one shared paper per exam per day, real All-India rank) + **3 personalized full-length mocks, one-time** + full solutions on every question + basic score report |
| **Pro** | **₹149 / month** or **₹649 / year** (₹54/mo) | Unlimited personalized full-length mocks, weak-topic drill papers, sectional + speed tests, full analytics and topic breakdown, Hindi, PDF export, all contests free |
| **Elite** | **₹299 / month** or **₹1,199 / year** | Everything in Pro + AI tutor (currently `/api/tutor/chat`, rate-limited to 5/min in `server.js:113`) + priority doubt response + early access |

**Why these numbers:**

- **₹649/year sits just under Testbook's ₹749** — close enough to be a serious product, cheap
  enough to be the obvious alternative. You are not competing with ixamBee's ₹0; you are competing
  with "₹0 but generic and finite."
- **₹149/month is the real workhorse.** Aspirants buy 2-3 months before the exam. A ₹149 monthly
  captures the same ₹300-450 as your current ₹299 annual, but with a renewal moment, a churn
  signal, and a much lower commitment barrier for an unknown brand. It sits inside the ₹99-499
  band and just below Adda247's ₹299/month bank subscription.
- **Margin check at ₹149/month.** Net of 18% GST: ₹126. Razorpay ~2% + GST on the fee: ~₹3.5.
  Net ~₹122. With the question bank, marginal AI cost per mock is ~₹0 (bank amortization plus
  the per-attempt `analyzePerformance` call, call it ₹1-2/user/month). **Gross margin above 95%.**
  Without the bank, at ₹8 per personalized paper, break-even is 15 papers/month — which a serious
  aspirant exceeds in the final six weeks. *This is why Move 1 comes before the price change.*
- **Kill starter and semester entirely.** Three tiers, clearly ordered.

### Free tier limits — what to change in code

- `User.tests_remaining` default: **5 → 3** (`models/index.js:15`). Three is enough to feel the
  product; five is enough to stop needing it before the exam.
- **The Daily All-India Mock must not decrement `tests_remaining`.** It is the habit engine and
  it costs ~₹0 to serve (one paper, cached, shared). Gate the *personalized* paper, never the
  daily one.
- Referral (`auth.js:49`, `auth.js:104`): referee gets +2, referrer gets +1. Flip it — the
  referrer is doing the work. Make it **+3 to the referrer, +3 to the referee**, and cap the
  referrer at 15 lifetime so it cannot be farmed.

### The free→paid trigger

Put the paywall at the moment of maximum felt need, which is **not** "you ran out of tests."

**Primary trigger — the weak-topic drill.** The user finishes their third free mock. The results
page shows the real analysis: *"Your accuracy in Simplification is 34% and in Syllogism is 41%.
These two topics cost you 22 marks today."* Then one button: **"Generate a 25-question paper on
just these two topics."** That button is the paywall. You are not selling "more tests" — you are
selling the fix to a problem you just proved they have, three seconds after proving it.

The infrastructure for this is already half-built: `exams.js:157-166` computes `weakTopics` today.
It just needs to reach the cache key and the UI.

**Secondary trigger — rank depth on the Daily Mock.** Free users see their All-India rank.
Pro users see percentile, topic-level comparison against the top 100, and time-per-question vs
toppers. Rank is the single most emotionally charged number in Indian exam prep; showing it and
then showing that there is more detail behind it is the cheapest upsell you have.

**Do not** use a countdown-timer discount or a fake "offer ends in 4 hours." This audience has
seen it from every incumbent and it reads as exactly what it is.

---

## 4. First 1,000 users

Ranked. **Do the top two this week and ignore the rest.** A solo founder running four channels
runs none of them.

### Channel 1 — Co-branded Daily Mock with Telegram channel admins *(highest conversion)*

Banking and SSC aspirants live on Telegram far more than on Reddit or Instagram. But the large
official channels (Bankersadda, Adda247) are owned by your competitors, and most large aspirant
groups ban links outright. **Do not post promotional links into groups** — it is against channel
rules, gets you banned, and it does not work.

The compliant play is a **white-labelled daily mock**. Approach channel admins in the 5k-50k
subscriber band — the ones who are not yet monetized and are starving for content to post daily.
Offer: *"I'll run a free daily IBPS Clerk Prelims mock for your subscribers, with an All-India
leaderboard branded to your channel, and send you the shift-wise topper list every morning at 8am
so you have something to post."* They get daily content and status; you get their audience.

**First action this week:** write one 6-line pitch message. DM 20 admins. Track replies in a
spreadsheet. Ship the first co-branded mock within 48 hours of the first yes — speed is the whole
pitch.

**Realistic delivery:** 20 DMs → 2-4 yes **[estimate]**. A 20k-subscriber channel posting a daily
mock link gets maybe 1-3% signup over three weeks **[estimate, unverified]** → **200-600 users per
active partner.** Three partners is 600-1,200 users.

**Honest odds:** most admins will ignore you. The ones who reply will ask what's in it for them
beyond content — have the topper-list-at-8am answer ready. This is a grind, and it is still the
best channel you have.

### Channel 2 — Coaching-centre white label *(highest conversion per user, lowest scale)*

Tier-2/3 bank and SSC coaching centres still run Sunday mocks on paper and hand-mark them. Offer
the centre a free digital mock with an automatic rank list, branded to them. The centre saves four
hours of marking; you get 50-200 students with a trusted introduction from their teacher, which is
the highest-trust acquisition available to you.

**First action this week:** list 10 coaching centres within reach (Google Maps, "bank coaching
near me" in your city plus two nearby towns). Walk in or call. Lead with *"I'll run your Sunday
mock for free and give you the rank list by Monday morning."* Not a partnership deck — a favour.

**Realistic delivery:** 10 approaches → 2-3 yes **[estimate]** → **100-300 users**, with activation
and retention far above any online channel because a teacher told them to.

### Channel 3 — SEO on exam-analysis and long-tail mock pages *(slowest, only one that compounds)*

**The app currently has zero public pages.** `frontend/src/App.jsx:79-97` routes everything either
to auth or behind `ProtectedRoute`, and `/` redirects straight to `/dashboard`. There is no
landing page, no exam page, no /terms — nothing for Google to index and nothing for a stranger to
read. That is a structural gap, and fixing it is also a Razorpay activation requirement (§6), so
it pays for itself twice.

Two page types, in order:

- **Shift-analysis pages, published within 4 hours of each exam shift.** Example targets:
  *"IBPS Clerk Prelims 10 October 2026 shift 1 exam analysis"*, *"IBPS RRB Office Assistant
  Prelims 6 December 2026 good attempts"*. These spike hard on the day, the window reopens every
  shift, and a new domain can rank because the query is brand-new. You have a structural advantage
  here: you can auto-generate a topic-wise difficulty breakdown from your own users' attempt data
  the same afternoon, which is genuinely better than the guesswork the big sites publish.
- **Long-tail free-mock pages.** *"ibps clerk prelims mock test free with solutions 2026"*,
  *"ssc cgl tier 1 mock test hindi free"*, *"ibps rrb office assistant free mock test"*. Each page
  serves that day's Daily Mock, playable without login, with signup required only to see the
  All-India rank.

**First action this week:** ship four static public routes — `/`, `/exams/ibps-clerk`,
`/exams/ssc-cgl`, `/exams/ibps-rrb-oa` — plus `robots.txt` and `sitemap.xml`. React SPA routes do
not index reliably; use Vite's static generation or prerendering for these four, or serve them as
plain HTML.

**Realistic delivery:** essentially **zero in month 1**. 100-400/month by month 4-6 if you publish
consistently **[estimate]**. Head terms like "SSC CGL mock test" are owned by Testbook and Adda247
and you will not take them this year. Say that out loud so you are not disappointed in week 3.

### Channel 4 — YouTube collab *(one shot, do it once)*

Commenting your link under coaching videos is spam, gets shadow-removed, and converts near zero.
The shape that works is a **co-branded All-India Free Mock**: a banking YouTuber in the 10k-100k
band announces a free mock on a fixed date, and does a live solution-discussion video the next
evening. They get two videos of content and a lead magnet; you get a burst of signups and a real
leaderboard that makes the product look populated.

**First action this week:** shortlist 5 banking/SSC YouTubers in that band, watch one video each so
the DM is specific, and send a dated proposal — *"Free All-India IBPS Clerk mock for your audience
on Sunday 5 Oct, leaderboard published Monday, you do the solutions video."*

**Realistic delivery:** 1 partner × 30k views × 1-3% → **300-900 signups** in a 72-hour spike
**[estimate]**. Expect 4 of 5 to ignore you.

### Deprioritized, and why

- **Reddit.** r/JEENEETards is 571k members ([GummySearch, Jun 2026](https://gummysearch.com/r/JEENEETards/))
  and would be a strong channel — **for JEE/NEET, which you are not targeting first.** The
  banking/SSC subreddits are an order of magnitude smaller and more link-hostile **[I did not
  verify their subscriber counts — check before spending time here]**. If you later go after GATE
  or JEE, Reddit moves to the top of the list. Today it does not.
- **WhatsApp broadcast groups.** High spam risk, low control, and account bans are common.
- **Instagram/paid anything.** No budget, and organic Instagram for exam prep needs daily creative
  output you do not have time to produce.

### Path to 1,000

| Channel | Month 1 | By month 3 (cumulative) |
|---|---|---|
| Telegram co-branded partners | 150 | 600 |
| Coaching centres | 80 | 250 |
| YouTube collab | 0 | 300 |
| SEO | 0 | 120 |
| Referral multiplier (~1.2x) | — | +250 |
| **Total** | **~230** | **~1,500** |

**Be honest about month 1: expect 200-350, not 1,000.** Anyone promising 1,000 users in 30 days
with zero budget is selling something.

---

## 5. Retention loops

The habit you need is: *aspirant opens the app every evening and takes something.* Map that to the
code.

### Already exists — fix rather than build

| Mechanic | Where | Problem |
|---|---|---|
| **Streak** | `User.streak`, incremented in `auth.js:146-154` | It increments on **login**, not on completing a test. A streak you earn by opening the app is worthless as a habit signal and trivially gamed. **Move the increment to attempt submission.** One-line-ish change, biggest retention ROI in the codebase |
| **Contests + leaderboard** | `Contest`, `ContestEnrollment` models; `GET /api/contests/:id/leaderboard` (`misc.js:132`); status cron (`server.js:227-243`) | This is the strongest mechanic you have already built, and it is **gated behind an ₹11 fee** (`Contest.enrollment_fee` default 11, `models/index.js:105`). Set the daily contest fee to **0**. The daily mock costs ~₹0 to serve and its rank list is the reason people come back. Charge for contests later, for prize events only |
| **Notifications + reminder cron** | `Notification` model; 5-min cron in `server.js:185-215` sending email + in-app | Email reminders to this cohort have low open rates **[estimate]**. The pipe is right; the delivery channel is wrong. See below |
| **Badges** | `UserBadge`, 6 types (`models/index.js:214-218`) | Defined but I found no award logic. Currently decorative. Low priority — wire `consistent` (7-day streak) and `topper` (top 10 in a daily mock) only |
| **Referral** | `Referral` model, `auth.js:49` and `auth.js:104` | Works, but asymmetric the wrong way (+2 referee, +1 referrer) and pays in a currency (`tests_remaining`) you are about to make unlimited. Re-denominate the reward as **Pro days**: refer a friend who completes one mock → both get 7 days of Pro |
| **Forum** | Full CRUD, posts/replies/votes (`misc.js:162-257`) | An empty forum is worse than no forum. **Hide it until you have 300 active users.** A "0 posts" page on day one signals a dead product |

### Must be built

1. **Push notifications.** You have an Android APK (Capacitor — see the `capacitor://localhost`
   origin in `server.js:31`), and the only outbound channels today are email and in-app
   `Notification` rows. The daily-mock reminder has to land as a push at a fixed time
   (7:30 p.m. is the right slot for working bank aspirants **[estimate — A/B it]**). Without push,
   every other retention mechanic on this list leaks.
2. **Exam-date countdown.** `User.target_exams` is a JSON array (`models/index.js:12`) with no
   associated date, and `ExamCategory` has no exam-date field. Add a `next_exam_date` per exam
   category and put **"43 days to IBPS Clerk Prelims"** at the top of the dashboard, in the push
   notification, and in the email subject line. Nothing motivates this cohort like the countdown,
   and it costs you one column and one component.
3. **Daily All-India Mock as a first-class object.** Reuse `Contest` with `enrollment_fee: 0` and
   a cron that creates tomorrow's contest per exam. Pre-generate the paper overnight so it is warm
   at 7 a.m. and the whole day's traffic hits one cached paper.
4. **Rank reveal as the results moment.** Today the results flow ends at a score. It should end at
   *"You ranked 412 of 1,847 today. Yesterday you were 680."* Rank movement is the reason to come
   back tomorrow; an absolute score is not.

**Ranked build order, if you only do three:** (1) streak on submission, (2) free daily contest +
rank reveal, (3) push notifications with the exam countdown.

---

## 6. Launch checklist

### Blockers — nothing ships until these are done

- [ ] **Disable `POST /api/payments/mock-complete` in production.** `payments.js:277-304`. Any
      authenticated user can call `/create-order` then `/mock-complete` with the returned
      `transaction_id` and get a paid plan activated for free. **There is no check that the
      transaction was created in mock mode** and no environment guard on the route. This is a
      direct revenue hole. Gate it on `NODE_ENV !== 'production'` or delete it.
- [ ] **Fix the webhook signature check.** `server.js:69` mounts `express.raw()` for
      `/api/payments/webhook`, so `req.body` is a **Buffer**. `payments.js:259` then computes the
      HMAC over `JSON.stringify(req.body)`, which stringifies the Buffer as
      `{"type":"Buffer","data":[...]}` — never matching Razorpay's signature. `req.body.event` on
      line 263 is `undefined` for the same reason. Every webhook will 400. Hash the raw buffer,
      then `JSON.parse` it for the event.
- [ ] **Turn off the `test_mode` allow-list.** `exams.js:59` and `exams.js:133` reject exam
      generation for any user without `users.test_mode = 1`. The first public user cannot take a
      test. Decide the replacement gate (plan + quota) before flipping it.
- [ ] **Raise `TEST_MODE_QUESTIONS`.** `exams.js:10` forces every paper to 15 questions regardless
      of the exam config. Shipping a 15-question paper labelled "IBPS Clerk Prelims mock test"
      when the real exam is 100 questions in 60 minutes is a trust-killer on first contact. Either
      serve full-length, or label it honestly as a "15-minute speed drill."
- [ ] **Answer-key QA on the first 500 questions.** Manually review a 50-question sample per exam
      before launch. One wrong key in an SSC quant question gets screenshotted into the Telegram
      group you just partnered with.

### Razorpay TEST → LIVE

Razorpay will not issue live keys without live website details, and requires
Terms & Conditions, Privacy Policy, Cancellation & Refunds policy, Contact Us, and Pricing pages
([Razorpay Docs — Business Website Details](https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details/);
[Razorpay, Payment Gateway Compliance 2026](https://razorpay.com/blog/payment-gateway-compliance/)).

- [ ] KYC: PAN, bank account, business-type declaration
- [ ] **Build the five policy pages.** They do not exist — there is no `/terms`, `/privacy`,
      `/refund` or `/contact` route anywhere in `App.jsx`, and no match for those strings in the
      frontend source. Link all of them in a footer on **every** page, per Razorpay's guidance
- [ ] **Refund policy must state concrete timelines** — Razorpay's compliance guidance calls out
      that vague language such as "refunds at seller's discretion" without a defined timeline
      triggers rejection. Use: *"Full refund within 7 days of purchase if fewer than 3 tests have
      been taken. Refunds processed within 5-7 business days to the original payment method."*
      Note that this is also a genuine differentiator — Adda247's stated policy is that all
      purchases are final and non-refundable ([adda247.com/refund.html](https://www.adda247.com/refund.html))
- [ ] Contact Us page with a working phone number, email, and address
- [ ] Set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` on Northflank
      production. Note `getRazorpay()` (`payments.js:8-13`) **silently returns null** and drops
      into mock mode if the key is missing or still the placeholder — a misconfigured deploy will
      hand out free plans rather than erroring. Add a startup assertion in production
- [ ] Register the webhook URL and test `payment.failed` end to end
- [ ] Add every new env var to `backend/.env.example` **and** the `DEPLOYMENT.md` table, per
      project convention

### Tax and legal

- [ ] **Confirm GST registration before charging GST.** (Done in code: checkout now adds no GST until `GST_RATE` is set, default 0. Original finding: `payments.js` added 18% unconditionally
      and the invoice email itemises it. Collecting an amount labelled GST without a GSTIN is a
      problem. **Talk to a CA** — I am not qualified to tell you what your obligation is. If you
      are not registered, keep `GST_RATE` unset and quote tax-inclusive prices)
- [ ] Invoice numbering (`PP-<timestamp>-<userid>`, `payments.js:148`) is not sequential. Check
      whether that satisfies your obligations once registered

### Product readiness

- [ ] Prune the exam list in the UI to the three launch exams
- [ ] Remove `starter` and `semester` from `PLANS` and `PLAN_DISPLAY`; fix `PLAN_RANK` ordering
- [ ] Hide the forum until ~300 active users
- [ ] Error monitoring (Sentry free tier) — you will not be watching logs at 11 p.m.
- [ ] One analytics event pipeline. Without `signup → first_mock_started → first_mock_submitted →
      paywall_seen → paid`, §7 is unmeasurable
- [ ] `DB_SYNC=none` in production — every new column (question bank, exam dates) needs a
      deliberate migration
- [ ] Load-check: 500 concurrent submissions on a free-tier Northflank container and a TiDB free
      cluster is the realistic failure point for a co-branded daily mock. Test before the first
      partner's mock, not after

---

## 7. Metrics

Five numbers, reviewed every Monday. **All targets are my judgement, not verified benchmarks** —
treat them as hypotheses to beat or revise, not as industry standards.

| # | Metric | Definition | Month 1 | Month 3 | Why it's on the list |
|---|---|---|---|---|---|
| 1 | **New signups / week** | Registered accounts | 60/wk (~250 total) | 130/wk (~1,500 total) | Channel throughput. The only pure acquisition number here |
| 2 | **Activation rate** | % of signups completing ≥1 full mock within 48h | 35% | 55% | The real bottleneck at this stage. A signup who never takes a mock is a wasted acquisition. If this is below 30%, stop all acquisition and fix onboarding |
| 3 | **D7 return-to-practice** | % of activated users who submit a 2nd attempt within 7 days | 20% | 35% | The habit loop. This number, not signups, decides whether the business exists |
| 4 | **Free → paid conversion** | % of activated users who pay within 30 days | 1.5% | 3.5% | Revenue. At 1,500 users and 3.5% on a ₹149/mo plan that is ~₹7,800 MRR — small, but it proves the price |
| 5 | **AI COGS per active user / month** | Total Gemini + Claude spend ÷ monthly active users | ≤ ₹15 | ≤ ₹5 | The number that kills you silently. Track it from week 1. If it rises with usage instead of falling, the question bank isn't working |

**Guardrail (not a growth metric, but watch it weekly):** **question-error reports per 1,000
questions served.** Target under 2. Add a one-tap "report this question" control on every solution
screen before launch. In this market a reputation for wrong answer keys is unrecoverable, and it
is the specific risk that "AI-generated" carries.

---

## What I would not do

- **Do not launch on all ten exams.** Ten shallow question banks beat by one deep one is not a
  close call.
- **Do not sell "AI-generated questions" as the headline.** It signals *possibly wrong* to an
  aspirant. Sell "a paper from your own mistakes."
- **Do not open the forum at launch.** An empty community reads as a dead product.
- **Do not post links in Telegram groups.** Against their rules, ineffective, and it burns the
  admin relationships that are actually your best channel.
- **Do not chase "SSC CGL mock test" head SEO this year.** Testbook and Adda247 own it. Take the
  dated shift-analysis queries instead.
- **Do not keep the ₹9 tier.** It costs more in support than it earns and it anchors the product
  as disposable.
- **Do not ship unlimited-tier pricing before the question bank exists.** At ~₹8 per generated
  paper, ₹499/year unlimited is a bet that your best users stay lazy.
