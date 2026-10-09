# ParikshaPro: first 1,000 students (growth plan)

Written 2026-10-10 by the growth PM. Product facts come from the verified fact sheet (origin/master `262e4a1`).
This replaces the channel/positioning parts of `docs/growth-plan.md` (2026-09-26). That doc assumed an
All-India Daily Mock, Hindi papers and different prices. **None of those are live.**

Companion files:
- [01-content-engine.md](01-content-engine.md): what to post on Reels / Shorts / FB, how often (cmo)
- [02-viral-loops.md](02-viral-loops.md): in-product sharing and referral, plus engineer tickets
- [03-community-outreach.md](03-community-outreach.md): Reddit, Telegram/WhatsApp admins, teachers (cmo)
- [04-budget.md](04-budget.md): Rs 0 / 2,000 / 10,000 per month

Legend: `[__]` = number not known yet. `[estimate]` = my guess, not research. `[verify]` = check before you rely on it.

---

## THIS WEEK (in order)

1. Pick one lead exam group and one test group (section 3). Write it down. It is your decision, not mine.
2. Check `PAPER_QUESTIONS_CAP` in prod. Sign up on a phone as a stranger. Note every point of friction.
3. Set up `support@` / `hello@` on parikshapro.in (free email routing). Run a WHOIS lookup and check what it shows.
4. Create brand-only YouTube, Instagram, Facebook Page, Telegram channel and WhatsApp Channel. Use the brand email only.
5. Create a "Demo Student" account on a brand alias. Use only this account for screen recordings and screenshots.
6. Run the baseline SQL (section 7) and start the weekly scorecard sheet. Exclude your own test accounts.
7. Schedule tickets T1 (referral link) and T5 (source field) from 02. Without them, no channel can be measured.
8. Post 3 short videos per [01-content-engine.md](01-content-engine.md). Cut each once and upload to Shorts, Reels and FB Reels.
9. Follow [03-community-outreach.md](03-community-outreach.md). Read the rules of 3 groups/subs, contribute without links, and ask 5 admins/teachers first.
10. Send the FLAG question (end of section 5) to a CA or lawyer. Do not edit the legal pages yourself.

---

## 1. Audience segments

| Segment | Who | Where they hang out | What they want | Fit today |
|---|---|---|---|---|
| Banking | IBPS PO/Clerk/RRB, SBI. Graduates, roughly 21-28 [estimate] | Telegram, YouTube, Instagram | Lots of timed practice, speed, sectional scores, cheap or free | Good. English section is part of the exam anyway |
| SSC / Railway | CGL, CHSL, RRB NTPC | Telegram, YouTube (heavily Hindi) | Hindi or bilingual papers, PYQs | Weak: **English only** and no PYQs |
| Grad / management | GATE, CAT | Reddit, YouTube, Telegram | Quality questions, deep analysis, doubt clearing | Good for the AI Tutor angle. Quality bar is high |
| UPSC Prelims | CSE aspirants | Telegram, r/UPSC, YouTube | Factually exact questions, current affairs | Risky: an AI factual error gets noticed fast |
| School-leaving | JEE, NEET, CUET, NDA | r/JEENEETards, Instagram, YouTube | Coaching-grade tests, PYQs | **Mostly under 18 = minors under DPDP.** Do not push until the consent question is settled |
| **Olympiad 6-10 (FLAG)** | **Parents and teachers. The child is not the audience** | School parent groups (only via teacher or admin), teacher networks, parent FB groups | Safe, cheap practice for their child or class | Bank must be "Ready" per class [verify which]. **DPDP parental consent is OPEN. No ads, DMs or content aimed at children** |

---

## 2. Positioning (by category, not by company)

**One line we can defend:**
"Timed practice papers in your exam's pattern, with negative marking, a worked solution for every question, your weak topics, and an AI Tutor for doubts. Start with 5 free tests."

| Versus | What they do | Where we win | Where we lose (say it honestly) |
|---|---|---|---|
| Classroom / video-coaching apps | Sell lectures. Tests are bundled into a batch | No lecture to sit through. Practise now, then read the solution and ask the AI Tutor | No teachers, no live classes, no community yet |
| Fixed test series | Same finite paper set for everyone | Fresh AI-written papers, mistakes practice ("Meri galtiyan"), topic roadmap, AI Study Notes | Papers are **[__ questions]** (15 if the cap is unchanged), so not full-length. Free tier is **Easy only**. Rankings are "among ParikshaPro students" and the pool is small |
| Free PDFs / YouTube quizzes | Free, but no timer, no marking, no analysis | Real timer, negative marking, section-wise score, autosave/resume, worked solutions | Needs signup + OTP. A PDF needs nothing |

**Weaknesses to state up front (do not hide them):**
- Questions are AI-written for practice. They are not PYQs and not expert-verified. Every question has a "Report" button.
- English only. Hindi exists in code but is off.
- New brand, no reviews yet. Not on Play Store, so promote the **web app only**.
- Not affiliated with NTA / UPSC / SSC / IBPS or any exam body. Never promise marks, rank or selection.

**Words we never use:** full-length, All-India rank, PYQ, real exam questions, expert-verified, Hindi papers,
unlimited, free forever, "valid 30 days", prices, "on Play Store", guaranteed selection, personalised paper (not verified).

---

## 3. Lead exam: **founder decision**

My suggestion, with the reasoning shown:

- **Lead: Banking (IBPS RRB PO/Clerk prelims, IBPS Clerk Mains).** Adults, so no minor issue. Practice-heavy exams.
  Quant and reasoning are where AI-written questions are most reliable [estimate]. Calendar per growth-plan.md:
  RRB Officer Prelims 21-22 Nov, RRB OA 6/12/13 Dec, Clerk Mains 27 Dec 2026 **[verify on ibps.in]**.
  A 15-question Easy paper can be sold honestly as a "15-minute daily speed drill".
- **Test group: one English-first adult exam, CAT or GATE.** It fits English-only, Reddit and the AI Tutor angle.
  Run it 2 weeks, then compare with banking on activation, not on signups.
- **Hold:** JEE/NEET/CUET/NDA (minors, DPDP). SSC (Hindi-first audience). UPSC (factual-error risk).
  Olympiad (parents/teachers only, after the DPDP answer).
- **How to decide after 2 weeks:** use `exam_popularity` plus activation by exam (SQL Q4). Follow the data, not this doc.

---

## 4. Channel priority (ranked by cost per student)

Cash cost is about Rs 0 for all of them. The real cost is **your hours per activated student**. Ranked by that [estimate].

| # | Channel | Cash | Effort / week | Expected role | Risk | First action |
|---|---|---|---|---|---|---|
| 1 | Referral from existing users (02) | Rs 0 | 1 h (+ eng tickets) | Multiplier on every other channel | Self-referral farming | Ship T1 (link + WhatsApp share) |
| 2 | Teachers / coaching centres (03) | Rs 0 + travel | 3 h | Small, high-trust cohorts with high activation | Slow. Centre may want branding | Call 5 local bank/GATE coaching centres |
| 3 | Group-admin partnerships, Telegram/WhatsApp (03) | Rs 0 | 2-3 h | Bursts of signups | Rejection. Bans if you post without permission | Permission-first message to 5 admins |
| 4 | Short video: Shorts + Reels + FB Reels (01) | Rs 0 | 4-6 h | Discovery, brand proof | Low reach in the first weeks. Music copyright | 3 videos, one edit, three uploads |
| 5 | Reddit exam subs (03) | Rs 0 | 2 h | Trust, feedback, early adopters | Bans for self-promotion | Read rules, answer questions as a disclosed brand |
| 6 | Own WhatsApp Channel + Telegram channel | Rs 0 | 1 h | Retention and re-engagement of people who opted in | Slow to grow on its own | Daily "1 question" post (02, no-engineer loops) |
| 7 | SEO public exam pages (02 T6) | Rs 0 + eng | eng time | Compounds slowly, about zero in month 1 [estimate] | None, only time | After T2 (OG/meta) |
| 8 | Paid boosts / ads (04) | Rs [__] | 1 h | Learning only, while payments are off | Burns cash, and AI cost per user too | Not before tracking exists (04) |

Rule: **at most 3 active channels at once.** Drop the worst one each fortnight using the scorecard.

---

## 5. Anonymity in practice (brand-only, within platform rules)

Goal: the public sees only "ParikshaPro". Platforms still know a real person is behind it, and that is fine.
**No fake identities.** Meta and others ban fake profiles. A ban kills the brand page too.

| Thing | Do this | What the public sees |
|---|---|---|
| Email | `support@` / `hello@` on parikshapro.in via free email routing to your inbox (04) | Brand address only |
| Domain WHOIS | .IN: public WHOIS usually shows "REDACTED" for personal fields. Privacy/proxy services are **not allowed** for .IN, and the registry does KYC [verify with your registrar]. Run `whois parikshapro.in` yourself | Country/state, registrar. Check it |
| YouTube | Channel on a Google account created with the brand email (or a Brand Account) | Channel name only |
| Facebook Page + Instagram | Page must be run by **your real personal FB profile**. That is Meta's rule, so follow it. Instagram Professional account linked to the Page | Page transparency shows the creation date and the **country** of the people who manage it, not names [verify on your Page Info tab] |
| Telegram channel | Phone privacy set to "Nobody". Do not turn on "Sign messages". Reply in groups using "send as channel" | Channel name. Admins are not listed to subscribers |
| WhatsApp Channel | Create it from your WhatsApp | WhatsApp says admin phone numbers are hidden from followers. **Do not create a WhatsApp Community** (admin numbers are visible there) |
| Reddit | One disclosed brand account, e.g. u/ParikshaPro. Never use alt accounts to vote or comment | Brand username |
| DMs / support | One brand inbox (email). Shared canned replies saved as a doc. No personal WhatsApp number anywhere | Brand replies only |

**Leak checklist (often missed):**
- Screen recordings: use the Demo Student account only. Hide browser profile picture, bookmarks and notifications.
- Images: strip EXIF/location metadata before upload. No room, desk, hands-with-rings or voice clips that identify you.
- Links: post only `parikshapro.in` links, never a `*.vercel.app` URL. Some include an account name [verify yours].
- OTP / transactional email "From" name and address must be the brand [verify the current sender].
- GitHub: if the repo is public, commit author names are public [verify repo visibility].
- In-person meetings (teachers, centres) are private. That is fine. Ask them not to post your name or photo.

> **FLAG: legal disclosure is NOT the same as marketing anonymity. Do not decide this yourself.**
> `frontend/src/legal/business.js` currently prints personal details on the public About / Contact / Terms /
> Privacy pages. The law may **require** some seller/proprietor/grievance-officer details on those pages:
> Consumer Protection (E-Commerce) Rules, IT Rules grievance officer, Razorpay and Play Store requirements.
> Question for a CA/lawyer: "For a sole proprietorship trading as NION / ParikshaPro, what is the minimum
> identity, address and contact data we must show publicly, and can a brand mailbox and a registered or
> office address replace personal ones?" Until then, marketing stays brand-only and the legal pages stay as they are.
> Also flag: Play Store and Google Ads may show the developer/advertiser legal name publicly (see 04).

---

## 6. Targets: set them after 2 weeks of measurement

| | Month 1 | Month 3 |
|---|---|---|
| Verified signups | [__] | [__] (goal: 1,000 cumulative) |
| Activated (at least 1 submitted test in 48 h) | [__] % | [__] % |
| D7 return (2nd submitted test within 7 days) | [__] % | [__] % |

**How to set them (day 14):**
- W = average verified signups/week over weeks 1-2. A = activation %.
- Month-1 target = W x 4 x [__] (pick a stretch factor you believe, e.g. 1.2-1.5 [estimate]).
- Arithmetic, not a forecast: 1,000 in 13 weeks = **about 77 verified signups/week on average**. If W is far below that, change channel or lead exam rather than working harder at the same thing.
- growth-plan.md guessed 200-350 users in month 1. That is its own estimate, not data.

---

## 7. What to measure (real data only)

**Available today:** Admin `/analytics` (daily_signups, plan_distribution, exam_popularity) and SQL on `users`, `exam_attempts`, `referrals`, `question_flags`.

Exclude your own accounts in every query, e.g. `AND u.email NOT IN (...)`. Deleted accounts have emails ending `@deleted.invalid`.

```sql
-- Q1 verified signups per week
SELECT YEARWEEK(created_at,1) wk, COUNT(*) signups, SUM(is_verified) verified
FROM users WHERE role='student' AND email NOT LIKE '%@deleted.invalid' GROUP BY wk ORDER BY wk;

-- Q2 activation: verified signups with >=1 finished attempt within 48h
SELECT YEARWEEK(u.created_at,1) wk, COUNT(DISTINCT u.id) verified, COUNT(DISTINCT a.user_id) activated
FROM users u LEFT JOIN exam_attempts a ON a.user_id=u.id
  AND a.status IN ('submitted','timed_out') AND a.submitted_at <= u.created_at + INTERVAL 48 HOUR
WHERE u.role='student' AND u.is_verified=1 GROUP BY wk ORDER BY wk;

-- Q3 D7 return: users whose 2nd finished attempt came within 7 days of the 1st
SELECT COUNT(*) users_with_first,
       SUM(second_at IS NOT NULL AND second_at <= first_at + INTERVAL 7 DAY) returned_d7
FROM (SELECT user_id, MIN(CASE WHEN rn=1 THEN submitted_at END) first_at,
             MIN(CASE WHEN rn=2 THEN submitted_at END) second_at
      FROM (SELECT user_id, submitted_at,
                   ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY submitted_at) rn
            FROM exam_attempts WHERE status IN ('submitted','timed_out')) x
      GROUP BY user_id) t;

-- Q4 activity by exam
SELECT exam_category_id, COUNT(*) attempts, COUNT(DISTINCT user_id) users
FROM exam_attempts WHERE status IN ('submitted','timed_out') GROUP BY exam_category_id ORDER BY users DESC;

-- Q5 referrals per week
SELECT YEARWEEK(created_at,1) wk, status, COUNT(*) n FROM referrals GROUP BY wk, status ORDER BY wk;
```
Column names were checked against `backend/models/index.js`. `created_at` assumes Sequelize `underscored` timestamps [verify with one `DESCRIBE users`].
Run these read-only.

**Missing, with the cheapest fix:**

| Gap | Cheapest fix |
|---|---|
| Where did a signup come from? | T5: optional "How did you hear about us?" field + store `?utm_source`. Until then, give each channel its own short link and compare the platforms' own click counts |
| Visits / landing views | Cloudflare Web Analytics or Vercel Web Analytics, both free and cookieless [verify the current free-tier limits] |
| Funnel steps (register opened, OTP done, test started) | Partly derivable with SQL (signup vs verified vs attempt). Full events later |
| Share clicks | Arrive with T1/T3 (02) |
| AI spend | Read the Gemini / Anthropic console daily during any push |

**Weekly scorecard (one page, every Monday):**

| Week | Verified signups | Activated % | D7 % | Referrals completed | Top exam | Q-reports per 1,000 Qs served | AI spend Rs | Top channel (by source) | One change for next week |
|---|---|---|---|---|---|---|---|---|---|
| W1 | | | | | | | | | |

---

## 8. Risks, honesty guardrails, stop rules

**Stop rules (pre-commit to these):**
- Activation below [__] % for 2 weeks: **stop acquisition** and fix onboarding/first test.
- Question reports above [__] per 1,000 questions served for an exam: **pause promoting that exam** and review the bank.
- AI spend above Rs [__]/day (the AI Tutor is open to every account): pause pushes and check rate limits.
- Any warning or removal from a platform or group: stop that tactic on that platform. Do not argue, do not make a new account.
- Server slow or erroring during a burst (free tier): stop partner pushes until it is fixed.

**Guardrails:**
- No invented numbers, ratings, testimonials, fake accounts, bots, pods or bought followers.
- Ranking claims: only "among ParikshaPro students (n = [__])".
- No posts in groups without admin permission. No mass DMs. No scraped contacts.
- Minors: no ads, DMs or content targeted at under-18s. Olympiad goes to parents/teachers only, after the DPDP answer.
  The DPDP Rules 2025 (notified 13 Nov 2025) phase child-consent duties in by about May 2027 per law-firm summaries [verify]. Treat them as needed now.
- Never mention the APK (debug-signed, not on Play Store). Never mention prices.

---

## 9. Worth paying for later vs not (short; details in [04-budget.md](04-budget.md))

- **Later:** 1 hour with a CA/lawyer (the FLAG), Play Store fee (after the legal-name check), paid creator collabs with ASCI-compliant
  disclosure **once payments are live**, a small boost test **once tracking exists**.
- **Never:** followers/likes, engagement pods, bulk WhatsApp senders, SEO "packages", install farms, "guaranteed views" influencer deals.
