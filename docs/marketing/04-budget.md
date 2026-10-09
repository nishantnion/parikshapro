# ParikshaPro: marketing budget (Rs 0 / Rs 2,000 / Rs 10,000 per month)

Written 2026-10-10. Part of [00-plan.md](00-plan.md). Content production is in [01-content-engine.md](01-content-engine.md).
Outreach is in [03-community-outreach.md](03-community-outreach.md).

Legend: `[__]` unknown number, `[estimate]` my guess, `[verify]` check the current price or rule before paying.
No CPCs, CPMs or conversion rates in this doc are research. They are placeholders for **your own** measured numbers.

**Ground truth while payments are OFF:** money spent can only buy **free signups and learning**. There is no revenue to pay it back.
Every rupee here is a learning cost, so cap it hard.

---

## 1. Rs 0 / month (start here, stay here until the scorecard is 2 weeks old)

| Need | Free option | Note |
|---|---|---|
| Brand email | Cloudflare Email Routing (or your registrar's forwarding) on parikshapro.in -> your inbox | Receiving is free. Sending *as* `support@` needs Gmail "Send mail as" + an SMTP sender, and several have free tiers [verify limits] |
| WHOIS privacy | .IN: personal fields usually shown as REDACTED by default. Paid privacy/proxy is **not allowed** for .IN [verify with registrar] | Run `whois parikshapro.in` and check. Do not buy a "privacy add-on" for .IN |
| Design | Canva free tier | Brand kit: logo, 2 colours, 1 font. No faces needed |
| Video edit | YouTube Create, Instagram Edits, Clipchamp free, phone screen recorder [verify availability in India] | One edit, three uploads (01) |
| Scheduling | Meta Business Suite (FB + IG), YouTube Studio, Telegram scheduled messages | All free |
| Web analytics | Cloudflare Web Analytics or Vercel Web Analytics (cookieless) | [verify free-tier limits] |
| Product analytics | SQL + scorecard sheet (00 section 7) | Google Sheets |
| Canned replies | One Google Doc shared by everyone who answers the brand inbox | |
| Links | Plain `parikshapro.in/...?utm_source=...` links | Avoid URL shorteners on Reddit (spam filters) |

**Do not buy at Rs 0:** anything. Not Canva Pro, not schedulers, not hashtag tools, not "growth" courses.

---

## 2. Rs 2,000 / month

Only once: the scorecard has 2+ weeks of data, T1 + T5 (+ T7) from [02-viral-loops.md](02-viral-loops.md) are live, and activation >= [__] %.

| Line | Rs / month | What it buys |
|---|---|---|
| Brand mailbox (only if routing + send-as is painful) | [__] [verify Zoho Mail / Google Workspace India price] | Proper `support@` inbox, shared by whoever answers |
| First paid test (section 4) | about 1,500 (one test, then stop and read the results) | One boosted Reel/Short, 7 days |
| AI-cost buffer | about 500 | Paid traffic also uses AI (tests + AI Tutor). Watch the console daily |
| Micro-creator **barter** | Rs 0 cash | Honest offer: co-made practice questions for their audience, credit in our posts. Expect most to decline. Payments are off, so we have no "free premium" to give |

**Do not buy at Rs 2,000:** Canva Pro "just because", paid scheduling tools, boosting every post, any creator fee yet.

---

## 3. Rs 10,000 / month

Only once: the Rs 2,000 test met its success metric, or you have a clear reason it failed that money can fix.

| Line | Rs | Note |
|---|---|---|
| CA/lawyer consult (one-off) | [__] | **Highest priority.** The 00 FLAG: public seller/grievance details, DPDP minors, GST. Do this even at Rs 0 if you can |
| Google Play developer fee (one-off) | US$25 one-time, about Rs [__] at today's rate | Third-party 2026 sources agree on $25 one-time [verify on Play Console]. **See the FLAG below before paying** |
| Paid test round 2 (Meta or YouTube) | 3,000-5,000 | Only a variant of what worked in test 1 |
| One paid micro-creator post | [__] | **Only if** test 1 showed paid traffic activates. Disclosure label is mandatory (ASCI influencer guidelines + govt endorsement guidelines: "#ad" / "Paid partnership"). Creator must not claim ranks, marks or "real exam questions" |
| AI-cost buffer | 1,000-2,000 | Scales with signups |

> **FLAG: paying platforms can expose identity.**
> - **Google Play:** the developer name and contact details (and for some accounts an address) appear on the store listing [verify current rules].
>   An *organisation* account (e.g. NION, needs a free D-U-N-S number) vs a *personal* account changes what is shown.
>   Third-party sources say personal accounts need a closed test with 12 testers for 14 days before production [verify].
>   Apps that target children fall under Play's **Families policy**, which matters for olympiad. Ask the lawyer first.
> - **Google Ads (YouTube ads):** advertiser verification can show the verified **legal name** in ad disclosures [verify].
> - **Meta ads:** the ad account must sit on a real person's profile or a real Business portfolio. Never a fake profile.
>   The Ad Library lists ads under the Page name. Check whether any payer/beneficiary field shows a personal name for India [verify].
> These are founder decisions after legal advice. Marketing anonymity does not override platform identity rules.

---

## 4. First paid test (one test, written down before spending)

| Field | Value |
|---|---|
| Hypothesis | Boosting our best organic short video to adults preparing for the lead exam brings verified signups that **activate at least as well as organic** |
| Creative | The organic video with the best watch-through in weeks 1-2 (01). Not a new ad |
| Where | Meta (one Reel, boosted to FB + IG) **or** YouTube. Not both |
| Audience | India, **age 21+** (never under 18; 18+ is the legal floor, 21+ fits bank/grad exams), exam-prep interests. No olympiad, no school exams |
| Landing | `/exams/<slug>` (T6) or `/register?utm_source=meta_test1&utm_campaign=<exam>` |
| CTA copy | "Start with 5 free tests." No price, no "unlimited", no rank promise, no "full-length" |
| Budget | Rs 1,500 total |
| Duration | 7 days, no edits mid-test |
| Success metric | Cost per **activated** student <= Rs [__] **and** paid activation % >= organic activation % - [__] points |
| Read-out | Day 8, in the scorecard |

**STOP RULE (pre-committed):**
- At 50 % of spend (Rs 750): if verified signups from this source < [__], stop.
- Stop at once if: the ad is disapproved, comments show people think it is paid/priced, AI spend > Rs [__]/day, or the server errors.
- Over budget is not an option. No "one more day".
- After the test: write 3 lines (what we learned, keep/kill, next test). If killed, return to Rs 0 channels for 4 weeks.

---

## 5. Prerequisites before ANY paid promotion

- [ ] Source tracking live: T5 (or at minimum utm links + a brand channel code, 02 section 3)
- [ ] Landing that is not a login wall: T6, or at least T2 so the link preview is not blank
- [ ] Referral anti-abuse T7 live (paid traffic attracts farmers)
- [ ] Fresh-signup test on a phone passes end-to-end (00 THIS WEEK #2)
- [ ] Question-report rate for the lead exam under the stop line (00 section 8)
- [ ] AI spend alert / daily check in place
- [ ] Payments still off => CTA is free signup only. No price in any ad
- [ ] **Minors never targeted.** No olympiad/school-exam ads at all until the DPDP answer
- [ ] Ad account on a real person/business (FLAG above). Legal-page question sent to a CA/lawyer

---

## 6. Cost-per-signup arithmetic (formulas, fill with your own numbers)

```
Cost per verified signup  (CPS) = Spend / verified signups from that source
                                = CPC / (click->register rate x register->signup rate x signup->verified rate)
Cost per activated student      = Spend / signups from that source with >= 1 submitted test in 48h
AI cost per student             = tests taken x AI cost per paper [__] + AI Tutor messages x cost per message [__]
True cost per student           = cost per activated student + AI cost per student
```

Worked example **with placeholders only**: CPC Rs [__], click->register [__] %, register->signup [__] %, signup->verified [__] %,
activation [__] %. Fill these from the test's own data on day 8. Do not plan with internet averages.

**Once payments are live (not now):** paid spend makes sense only if
`free->paid conversion [__] % x net revenue per payer after fees/GST Rs [__] >= true cost per student`.
Until then, the only "return" is learning, so the stop rule matters more than the target.

---

## 7. Worth paying for later vs not

| Worth it later | When | Not worth it (ever) | Why not |
|---|---|---|---|
| 1 hour with a CA/lawyer | Now, before any push | Follower / like / view packages | Fake, breaks platform rules, ruins trust and reach |
| Brand mailbox on the domain | When inbox volume needs it | Engagement pods / comment groups | Inauthentic behaviour. Platforms penalise it |
| Play Store fee (US$25 one-time) | After the legal-name and Families-policy check | Bulk WhatsApp sender tools | Spam, number bans, likely illegal under consumer/telecom rules |
| Transactional email domain setup (SPF/DKIM) | Before scaling signups (OTP deliverability) | SEO "packages" / backlink bundles | Spammy links can hurt more than help |
| Paid creator collabs (with disclosure) | **After payments are live** and activation is proven | App-install farms / incentivised installs | Fake users, AI cost, Play policy risk |
| Small boost tests | After the section 5 checklist | Influencer packages with "guaranteed views" | Views get bought from bots. Unmeasurable |
| Canva Pro / scheduler | Only if posting 5+ times/week for a month | Paid "exam group" lists / scraped contact data | DPDP violation, spam |
