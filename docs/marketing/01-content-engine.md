# 01 - Content engine (brand-only, phone-made, free tools)

**Date:** 2026-10-10 · **Owner:** CMO · **Scope:** what ParikshaPro posts, where, how often, and how
one person makes it in an hour a day. Where users come from and what we count is pm-growth's job:
[00-plan.md](00-plan.md), [02-viral-loops.md](02-viral-loops.md), [04-budget.md](04-budget.md).
Community and partner outreach is in [03-community-outreach.md](03-community-outreach.md).

---

## 0. What we can say (read this before writing anything)

Everything below uses only these claims. If a post needs something that isn't on this list, don't
post it.

| We can say | Never say |
|---|---|
| "Timed practice tests in your exam's pattern, with negative marking" | "full-length mock", "100-question mock", "real exam questions", "PYQ" |
| "[__ questions] per paper" (founder to confirm: the default is 15) | any question count we haven't confirmed |
| "5 free tests to start" (Easy level) | "free forever", "valid 30 days", any price, "buy now" |
| "Worked solution for every question" + "topic-wise analysis" + "AI analysis on request" | "expert-verified", "checked by toppers" |
| "Meri galtiyan: practise the questions you got wrong" | |
| "AI Tutor: ask any doubt" (open to every account right now) | "1-on-1 doubt support", "teachers" |
| "Answers autosave; if the app closes, you can resume" | "never lose a test" (absolute claims) |
| "Rank among ParikshaPro students" (only if you need to; numbers are small) | "All-India rank", "AIR" |
| "Questions are AI-written for practice" | "Hindi papers" (the app is English-only today; Hinglish captions are fine) |
| "Not affiliated with NTA, UPSC, SSC, IBPS or any exam body" | "selection guaranteed", "score 150+", "crack [exam]" |
| "Sign up in your browser: link in bio" | "on Play Store", "download the app" (no public APK page exists yet) |

Mechanism stays in the background. We lead with what the student gets (a breakdown of which topics
cost them marks), not with "AI-powered". "AI-written" appears as an honest label, not a headline.

---

## 1. The one-hour-a-day routine

### Weekly rhythm (60 minutes a day, no more)

| Day | Type | The 60 minutes |
|---|---|---|
| Sun | **Batch day** | 10 min: pick 5-6 ideas from the calendar (Section 4) and check the facts in each (textbook, NCERT, official notification). 40 min: make them from Canva templates or screen recordings. 10 min: schedule them in Meta Business Suite and YouTube Studio. |
| Mon / Wed / Fri | **Post day** | 10 min: publish or check the scheduled post, cross-post to Telegram and the WhatsApp Channel. 20 min: reply to every comment on the last 3 posts. 30 min: value-first community time ([03-community-outreach.md](03-community-outreach.md) §1). |
| Tue / Thu | **Reply day** | 60 min: Reddit and Quora answers ([03](03-community-outreach.md) §4), DM replies, partner outreach (max 2 a day). |
| Sat | **Reply + review** | 40 min: replies. 20 min: weekly review (Section 6). |

Rules that keep the routine alive:
- **Build templates once.** Make one Canva template per format (Section 3). After that, each new post is mostly a text swap.
- **One idea becomes three to five posts.** For example, a Reel goes to Instagram, Facebook, YouTube Shorts, the Telegram channel and the WhatsApp Channel without changes. If it was a carousel, also post it as a Telegram/WhatsApp image album.
- **Fact-check comes before design.** AI-written content can be wrong. Before anything is posted, check each question and explanation against a textbook, NCERT or the official notification. If it can't be verified, cut it. One wrong answer in public costs more than ten good posts earn.

### Free tools (free tier is enough; re-check before relying on it)

| Job | Tool | Note |
|---|---|---|
| Screen recording | Android's built-in screen recorder (Quick Settings) | Turn on Do Not Disturb first, so no personal notification, contact name or WhatsApp preview appears on screen. |
| Images, carousels, Reel text frames | Canva (free plan) | Use only free elements. Some templates and elements are Pro-only and carry a crown icon, so skip those. |
| Video editing | YouTube Create (Google), Edits (Meta), VN Editor | All three are free to download [verify the current free tier and watermark on install]. **CapCut is blocked in India** (since 2020, still blocked per 2026 reports), so don't plan around it. |
| Scripts and fact-check notes | Google Docs / Google Sheets | Keep one sheet as the content log: date, platform, format, topic, fact source, link. |
| Scheduling FB + IG | Meta Business Suite (free) | Schedules Reels, posts and stories for both. |
| Scheduling YT | YouTube Studio (free) | Schedule Shorts. Write the title and description there. |
| Telegram / WhatsApp Channel | Native apps | Telegram supports scheduled messages (long-press the send button). For the WhatsApp Channel, post manually. |
| Audio | Licensed in-app audio only: Instagram/Facebook in-app library (business accounts get a restricted "commercial" set), YouTube Audio Library / Shorts audio | Silence plus on-screen text is fine. Never use downloaded film songs. |
| Visit counting | Cloudflare Web Analytics or Vercel Web Analytics | **Engineer ticket**: this needs a script tag in the app, and nothing is installed today. See Section 2.3. |

No face, no voice. Every format below uses text-on-screen, screen recordings, slides or polls. Any
video should make sense with the sound off.

---

## 2. Brand page setup checklist

### 2.1 Identity rules (all platforms)

- [ ] Handle: try `parikshapro` everywhere. Fallbacks, in order: `parikshapro.app`, `parikshaproapp`, `team.parikshapro` [check availability]. Avoid "official" in the handle, because aspirants may read it as "official exam body".
- [ ] Display name `ParikshaPro`. Profile picture is the logo (`frontend/public/favicon.svg` exported to PNG). No person anywhere.
- [ ] Contact: `[brand email/handle]` only. The support address the app shows today looks personal, so set up a brand mailbox (e.g. support@[domain] through free email routing) as a separate, legally reviewed change. **Don't copy anything from `frontend/src/legal/business.js`.**
- [ ] Phone: never the founder's number. **WhatsApp and Telegram both need a number.** Use a dedicated brand SIM (recharge cost goes in [04-budget.md](04-budget.md)). On Telegram, set Privacy > Phone number > Nobody. A WhatsApp Channel hides the admin's number from followers (per WhatsApp's Channels privacy policy), but any 1:1 chat or group message from that number shows it.
- [ ] Admin accounts: Facebook Pages need a personal profile as admin. That admin is not listed on the Page, but "Page transparency" can show admin country [verify]. Use 2FA on every account.
- [ ] Demo account for recordings: name `Demo Student`, a brand email, the [lead exam] chosen. Blur the email and referral code in every recording.

### 2.2 Per platform

| Platform | Set up | Bio (copy-paste) | Pinned |
|---|---|---|---|
| **Instagram** | Professional account (Creator or Business). Category: Education. | `Timed practice tests in your exam's pattern, negative marking included. Topic-wise analysis + solutions. 5 free tests to start. Not linked to any exam body.` | "Start here" carousel (P1 below) + the best-performing Reel |
| **Facebook** | Page, category Education. Connect to IG in Meta Business Suite. | Same as IG. Add: `Questions are AI-written for practice.` | P1 as an image post |
| **YouTube** | Channel created as a brand account ("create a channel with a business or other name") so the Google account name isn't shown. | `Short practice drills for SSC, Banking, JEE, NEET and UPSC aspirants: one question, one common mistake, one fix. ParikshaPro gives you timed practice tests in your exam's pattern with topic-wise analysis. 5 free tests to start. Questions are AI-written for practice. Not affiliated with any exam body.` | Channel trailer = C3 (the autosave demo) |
| **Telegram** | **Channel** (not a group) at `t.me/parikshapro` [check]. Comments off at first. Add a discussion group only when there's time to moderate it. | `Daily practice question + the mistake most people make. Free practice tests: [app URL]. AI-written practice questions; not affiliated with any exam body. Contact: [brand email/handle]` | P1 text version |
| **WhatsApp Channel** | Create it from the brand-SIM WhatsApp account. | Same as Telegram, shortened to 2 lines. | Channel description carries the bio, since there is no pin. |
| **Reddit** | Account `u/ParikshaPro_team` [check]. Being brand-named makes the affiliation obvious, which counts as disclosure. | `Part of the ParikshaPro team (practice tests for Indian exams). I answer prep questions here; I won't DM you.` | None. Don't post promos from this account; see [03](03-community-outreach.md) §4. |
| **Quora** | Brand profile or Space named ParikshaPro [verify Quora's current business-profile rules; pseudonyms reportedly allowed since 2021]. | `Team ParikshaPro: practice tests for Indian competitive exams. Answers are general study help; we don't promise marks or ranks.` | None |

**P1 "Start here" pinned carousel (6 slides):**
1. `What ParikshaPro is`: timed practice tests in your exam's pattern, negative marking included.
2. `What you get after every test`: score, section-wise breakdown, weak and strong topics, a worked solution for every question.
3. `What's free to start`: 5 tests (Easy level), AI analysis, the AI Tutor for doubts, Meri galtiyan mistakes practice.
4. `What it is not`: not past papers. Questions are AI-written for practice. English only for now. Not affiliated with any exam body. For syllabus and pattern, confirm with the official notification.
5. `How to start`: link in bio, sign up with email, pick your exam.
6. `Found a wrong question? Tell us`: [brand email/handle].

### 2.3 Link in bio and tracking (be honest with yourself)

- Link: `[app URL]/register?utm_source=instagram&utm_medium=bio&utm_campaign=organic_oct`. Swap `utm_source` per platform: `facebook`, `youtube`, `telegram`, `whatsapp`, `reddit`, `quora`.
- **The app does not record UTMs or signup source today.** The tags do nothing until one of these ships:
  1. **Engineer ticket:** add Cloudflare Web Analytics (free, cookieless, one script tag) and count visits to `/register` [verify whether it shows query strings; if not, the tags won't help].
  2. **Engineer ticket:** an optional "How did you hear about us?" dropdown at signup. Cheapest truthful source data.
- Until then, use what platforms count natively. Instagram profile insights show external link taps. Compare those against daily signups in the admin `/analytics` page.
- Don't pay for a link-in-bio tool. One link to `/register` is enough.

---

## 3. Repeatable formats

Each format gets one Canva template. "Why it spreads" is the share or save reason. If a post has
none, don't make it.

| # | Format | Structure | Length | Why it spreads |
|---|---|---|---|---|
| F1 | **Mistake of the day** | Question on screen, then "most people pick ___", then why that's wrong, then the 1-line fix | Reel/Short 15-25 s, text only | People tag the friend who makes this mistake. It also gets saved for revision. |
| F2 | **Which topic cost you marks** | Carousel: hook, then 4-5 topics with the trap in each, then "comment yours", then CTA | 6-7 slides | Comments ("mine was DI") feed the algorithm and show us future topics. |
| F3 | **Exam-day checklist** | Single image or 5 slides, using "per official admit card instructions" wording | 1-5 slides | Forwarded to WhatsApp groups the night before. The most forwardable thing we can make. |
| F4 | **Negative-marking maths** | Marking scheme, then expected-marks maths for a blind guess vs one-option-eliminated guess, then the rule of thumb | Reel 20-30 s or 4 slides | Settles arguments. Gets shared into group chats as proof. |
| F5 | **Poll: attempt or skip?** | Question (or a situation), then a native poll, then the answer + reasoning next day | Story / Telegram / WA Channel / YT post poll | One tap to engage. The reveal next day brings people back. |
| F6 | **Rate-my-result (safe version)** | Student DMs only `score %` + `weakest topic`. We post an anonymous card "Sample from a reader: 58%, weak at Percentages", then a 3-step fix. | 3 slides | Feels personal, and others see themselves in it. |
| F7 | **Tutor asks: explain this in 30 s** | Day 1: a concept prompt ("Explain why average speed isn't the average of speeds"), comments compete. Day 2: screen recording of the AI Tutor's explanation, checked by us, plus credit to the best comment (with permission). | Post + Reel 20-30 s | Challenge format. People comment to show off. |
| F8 | **Pattern quiz** | 3-5 practice questions in the [lead exam] pattern, labelled `Practice question (AI-written)`, answers in the last slide or the next post | 5-6 slides | Quiz-yourself content gets saved. Answer-in-the-last-slide drives full swipes. |
| F9 | **What happens after you submit** (product demo) | Screen recording of the demo account: submit, score, section chart, weak topics, one worked solution. Every number captioned `Sample data`. | 20-30 s | The only "ad" format. Shows the payoff, not the features. |
| F10 | **Revision sheet** | One topic: 5 formulas or facts on one image, from AI Study Notes and **checked against a textbook** | 1 image | Screenshot-and-save. Gets forwarded to study groups. |

**F6 safety, every time:**
- Don't solicit. Only respond to people who message us first, and only ask after posting an open call.
- Collect only score % and topic. Never a name, photo, roll number or screenshot of their scorecard.
- Ask in writing "Can we post this anonymously?" and "Are you 18 or older?". Skip it on a no or no answer. Many JEE/NEET aspirants are 17.
- Don't keep a sheet of handles. Delete the DM thread after posting.

**F8 safety:** never write "asked in [exam] [year]", "PYQ" or "expected question". The label is
`Practice question (AI-written)`. Add `checked against [source]` only if you actually checked.

---

## 4. 30-day calendar

**Lead exam is the founder's call.** Examples are written so you can swap `[lead exam]` (and the
marking scheme) for SSC CGL / IBPS Clerk / JEE Main / NEET / UPSC Prelims. Every marking scheme
below is as configured in the app and **must be checked against the official notification** before
posting. Primary platform first. Every item also goes to Telegram and the WhatsApp Channel.

| Day | Platform (primary + cross-post) | Format | Topic | Card |
|---|---|---|---|---|
| 1 | IG/FB pin, Telegram, WA | P1 | Start here | P1 |
| 2 | IG Reel + YT Short + FB | F1 | 20% up then 20% down | C1 |
| 3 | IG Story poll, Telegram, WA poll | F5 | Attempt or skip: you can eliminate 1 option | C2 |
| 4 | IG Reel + YT Short | F9 | Phone died mid-test: what happens | C3 |
| 5 | IG/FB carousel | F4 | Negative-marking maths for [lead exam] | C4 |
| 6 | IG Reel + YT Short | F1 | Average speed trap (60 and 40 km/h) | C5 |
| 7 | Telegram, WA | F10 | Percentage-fraction table | C6 |
| 8 | IG/FB carousel | F2 | 5 Quant topics that quietly cost marks | C7 |
| 9 | IG Story + YT post poll | F5 | Poll reveal + new poll: "the 2-minute rule" | C8 |
| 10 | IG Reel + YT Short | F7 day 1 | "Explain in 30 s: why 10% profit + 10% loss = loss" | C9 |
| 11 | IG Reel + YT Short | F7 day 2 | Tutor's explanation + best comment | C10 |
| 12 | IG/FB carousel | F8 | Pattern quiz: 5 Reasoning (syllogism) questions | C11 |
| 13 | IG Reel + YT Short | F1 | English: "One of the students ___" | C12 |
| 14 | All | Review | Repost the best post of weeks 1-2 with a new hook | - |
| 15 | IG/FB carousel | F6 | Open call: "Send us your score % + weakest topic" | C13 |
| 16 | IG Reel + YT Short | F9 | What Meri galtiyan does with your wrong answers | C14 |
| 17 | IG/FB carousel | F2 | JEE/NEET swap: 5 Physics/Bio traps [lead exam] | C15 |
| 18 | IG Reel + YT Short | F1 | Successive discount 20% + 10% is not 30% | C16 |
| 19 | IG/FB carousel | F6 | Rate-my-result #1 (anonymous, consented) | C17 |
| 20 | Telegram, WA, IG Story | F5 | "Last 15 minutes: revise or attempt more?" | C18 |
| 21 | IG/FB carousel | Myth vs fact | "Mock scores predict nothing?" Use mocks right | C19 |
| 22 | IG Reel + YT Short | F4 | UPSC swap: when a blind guess is break-even | C20 |
| 23 | IG/FB carousel | F8 | Pattern quiz: 5 GA/Polity practice questions | C21 |
| 24 | IG Reel + YT Short | F9 | "Which topic cost you marks": the weak-topic screen | C22 |
| 25 | IG/FB carousel | F3 | How to read an exam notification (5 things to find) | C23 |
| 26 | IG Reel + YT Short | F1 | Reasoning: "Some A are B" trap | C24 |
| 27 | Telegram, WA | F10 | Error-log template (how to keep one) | C25 |
| 28 | All | Review | Repost the best post + "what should we make next?" poll | - |
| 29 | IG/FB carousel | F2 | "Your first practice test: a 5-step plan" | C26 |
| 30 | All | Recap | Top 5 mistakes of the month, as one carousel | C27 |
| float | All | Seasonal | Night before [lead exam] [date] | S1 |
| float | All | Seasonal | Exam day [lead exam] [date] | S2 |
| float | All | Seasonal | Day after [lead exam] [date] | S3 |
| HOLD | FB (parents) | Parent note | Olympiad practice for classes 6-10, **HOLD until DPDP consent is resolved** | H1 |

Seasonal slots replace that day's planned post. Get the date from the official site only; don't
guess.

### Default CTA (use on every card unless the card says otherwise)

> `Free to start: 5 timed practice tests (Easy level), each with worked solutions and topic-wise analysis. Sign up with just an email. Link in bio.`
> Short version (Reel overlay): `5 free practice tests: link in bio`

Default footer line (carousels, last slide; Telegram/WA posts):
`AI-written practice questions · Not affiliated with any exam body · Confirm pattern in the official notification`

Hashtags: Instagram caps posts at **5 hashtags** (since Dec 2025 [verify still current]), so use
the first 5 there. YouTube and Facebook can take the full set. Never use `#PYQ`, `#AIR`, or an exam
body's own handle.

### Cards

**C1 · F1 · 20% up, then 20% down**
- Hook: `Price +20%, then -20%. Back to the same price?` (big text, 2 s)
- Beats: (1) "Most people say yes." (2) 100 → 120 → 96. (3) Net = -4%. (4) Rule: +x% then -x% = -x²/100 %. (5) "Save this for the exam hall."
- Caption: `Up 20, down 20 does not mean back to zero. Successive % change is the most common silly mistake in Quant. Save it.`
- Tags: `#Percentage #QuantTricks #SSCCGL #BankingExams #MathsTricks #CompetitiveExams`
- CTA: default (short).

**C2 · F5 · Attempt or skip?**
- Hook: `You've cut one option. 3 left. Negative marking is on. Attempt?`
- Beats: native poll (Attempt / Skip). Next day, reveal using C4's maths.
- Caption: `Vote first, then we'll show the maths tomorrow. [lead exam] marking: +[__] / -[__] (confirm in the official notification).`
- Tags: `#NegativeMarking #ExamStrategy #MockTest #IBPSClerk #SSC #Aspirants`
- CTA: `Practise the decision in a timed test: link in bio.`

**C3 · F9 · Phone died mid-test**
- Hook: `Battery died at Q11. Is the test gone?`
- Beats: (1) Demo account mid-test. (2) Close the app. (3) Reopen: same question, same time left. (4) Text: `Answers autosave as you go.`
- Caption: `Calls, low battery, app closed by mistake: open the test again and carry on from where you stopped. (Demo account, sample test.)`
- Tags: `#MockTest #OnlineTest #ExamPreparation #SSCCGL #JEEMain #StudyApp`
- CTA: default.
- Safety: don't say "never lose a test". DND on. Blur the email.

**C4 · F4 · Negative-marking maths ([lead exam])**
- Hook: `Is a blind guess worth it in [lead exam]?`
- Beats, with the sample marking +2 / -0.5 (SSC-type): (1) Blind guess, 4 options: 0.25×2 - 0.75×0.5 = **+0.125** expected. (2) One option cut: (1/3)×2 - (2/3)×0.5 = **+0.33**. (3) Two cut: **+0.75**. (4) "Expected marks, not a promise. Time spent guessing has a cost too."
- Swap points: IBPS-type +1/-0.25 (blind = +0.0625); JEE/NEET-type +4/-1 (blind = +0.25); UPSC-type +2/-0.67 (blind ≈ 0). All need confirming in the official notification.
- Caption: `The maths of guessing, explained in 4 slides. Your exam's marking decides the answer, so check the official notification.`
- Tags: `#NegativeMarking #ExamStrategy #SSCCGL #IBPS #NEET #ExamTips`
- CTA: default.

**C5 · F1 · Average speed trap**
- Hook: `60 km/h going, 40 km/h back. Average = 50?`
- Beats: (1) "No." (2) Take 120 km: 2 h + 3 h = 5 h. (3) 240/5 = **48**. (4) Rule: 2ab/(a+b) for equal distances.
- Caption: `Average speed is not the average of speeds. Tag the friend who wrote 50.`
- Tags: `#TimeSpeedDistance #QuantTricks #SSC #BankExams #Maths #Aspirants`
- CTA: default (short).

**C6 · F10 · Percentage-fraction table**
- Hook (image title): `1/6 = 16.66%. Know the rest by heart?`
- Beats: one image with 1/2 to 1/12 and their percentages. Check every value.
- Caption: `Screenshot it. Saves 10 seconds per DI question.`
- Tags: `#Percentage #DataInterpretation #BankingExams #SSCCGL #QuantTricks #Revision`
- CTA: default.

**C7 · F2 · 5 Quant topics that quietly cost marks**
- Hook (slide 1): `You didn't fail Quant. You failed these 5 traps.`
- Beats: one slide each for successive %, average speed, profit-loss on the same SP, ratio after mixing, units/decimals. Then `Comment the topic that got you`. Then CTA.
- Caption: `Which one is yours? Comment the topic; we'll make a drill for the most common one.`
- Tags: `#Quant #SSCCGL #IBPSClerk #MockTest #ExamPreparation #StudyTips`
- CTA: `Find your own weak topics: every free practice test ends with a topic-wise breakdown. Link in bio.`

**C8 · F5 · Poll reveal + "2-minute rule"**
- Hook: `Yesterday most of you said ___ [fill from the actual poll result].`
- Beats: (1) Reveal with C4's maths. (2) New poll: `Stuck for 2 minutes on one question: move on?`
- Caption: `Poll answers from you, maths from us.`
- Tags: `#ExamStrategy #TimeManagement #MockTest #Aspirants #SSC #BankExams`
- CTA: default.
- Safety: report only the real poll result. Never invent a percentage.

**C9 · F7 day 1 · Explain in 30 s**
- Hook: `Sell two items at the same price: +10% on one, -10% on the other. Profit, loss or neither? Explain in 30 seconds.`
- Beats: text-only Reel, then "Best explanation gets credited tomorrow."
- Caption: `Comment your explanation. Tomorrow: the answer and the best comment (with permission).`
- Tags: `#ProfitAndLoss #QuantTricks #SSC #BankingExams #MathsChallenge #Aspirants`
- CTA: none (engagement post).

**C10 · F7 day 2 · Tutor's explanation**
- Hook: `Answer: a 1% loss. Here's why.`
- Beats: (1) Screen recording of asking the AI Tutor in the demo account. (2) Its answer, trimmed. (3) Our 1-line check: x²/100 = 1%. (4) Credit to `@[commenter]`, only if they said yes in writing.
- Caption: `We asked the ParikshaPro AI Tutor and checked the answer. Credit to @[__] for the best explanation.`
- Tags: `#ProfitAndLoss #DoubtSolving #SSC #IBPS #QuantTricks #StudyApp`
- CTA: `The AI Tutor is open to every free account: link in bio.`
- Safety: if the Tutor's answer is wrong or muddled, don't post it as-is. Fix it or show it as "AI got this one wrong; here's the fix".

**C11 · F8 · Pattern quiz: Syllogism**
- Hook (slide 1): `5 syllogism questions. Answers on the last slide. No scrolling ahead.`
- Beats: 5 slides, each labelled `Practice question (AI-written)`. Slide 7: answers + 1-line logic each.
- Caption: `Score yourself out of 5 and comment it.`
- Tags: `#Reasoning #Syllogism #BankingExams #SSCCGL #PracticeQuestions #Quiz`
- CTA: default.
- Safety: check every answer by hand. Never say "asked in [exam]".

**C12 · F1 · English: "One of the students ___"**
- Hook: `One of the students ___ absent. Is or are?`
- Beats: (1) "Most write 'are'." (2) Subject = "One", so **is**. (3) Similar: "Each of the boys has".
- Caption: `Subject-verb agreement: free marks in English, if you don't fall for the plural.`
- Tags: `#EnglishGrammar #SSC #BankExams #ErrorSpotting #CompetitiveExams #Aspirants`
- CTA: default (short).

**C13 · F6 · Open call**
- Hook: `Send us 2 things: your last mock score % and your weakest topic.`
- Beats: (1) What to send (score %, topic, nothing else). (2) What we do: an anonymous 3-step fix plan. (3) "We'll ask before posting anything. 18+ only."
- Caption: `No names, no screenshots, no photos. Just % and topic. Reply in DM; we'll answer every one.`
- Tags: `#MockTest #ExamPreparation #SSCCGL #IBPS #StudyPlan #Aspirants`
- CTA: default.
- Safety: see F6 rules. Don't reply with a sales pitch. Answer with a plan.

**C14 · F9 · Meri galtiyan**
- Hook: `Your wrong answers, in one place.`
- Beats: (1) Demo account, results. (2) Open Meri galtiyan. (3) Reattempt one question. (4) Text: `Sample data`.
- Caption: `Every question you got wrong goes into Meri galtiyan so you can practise it again. (Demo account, sample data.)`
- Tags: `#MistakeLog #MockTest #ExamPreparation #SSC #NEET #StudySmart`
- CTA: default.

**C15 · F2 · JEE/NEET swap: 5 traps**
- Hook: `At the top of a throw, velocity is 0. Is acceleration 0 too?`
- Beats: one trap per slide (top-of-flight acceleration = g; sign conventions; units; "not" in NEET statement questions; reading "incorrect" vs "correct"). Then `Comment yours`.
- Caption: `Five places where knowing the concept isn't enough. Check yourself.`
- Tags: `#JEEMain #NEET #Physics #NEETPreparation #JEEPreparation #ExamTips`
- CTA: default.
- Safety: audience includes 17-year-olds. Content is fine; don't run F6 off this post.

**C16 · F1 · Successive discount**
- Hook: `20% off, then 10% off. That's 30% off?`
- Beats: 100 → 80 → 72, so **28%**. Rule: a + b - ab/100.
- Caption: `Shops know this trick. Now you do too.`
- Tags: `#Discount #QuantTricks #SSC #BankingExams #Percentage #Aspirants`
- CTA: default (short).

**C17 · F6 · Rate-my-result #1**
- Hook: `A reader: 58% overall, weakest in Percentages. Here's the plan.`
- Beats: (1) An anonymous card with `Shared with permission`. (2) 3 steps: drill + timing + error log. (3) "Your turn: DM % + topic."
- Caption: `Shared anonymously, with permission. If this is you too, save the plan.`
- Tags: `#StudyPlan #MockAnalysis #SSCCGL #IBPS #ExamPreparation #Aspirants`
- CTA: default.
- Safety: written consent + 18+ confirmed. If no real submission arrives, **skip this day**. Don't fabricate one.

**C18 · F5 · Last 15 minutes**
- Hook: `15 minutes left. Revise your answers or attempt more?`
- Beats: poll, then the answer next day: depends on accuracy so far + marking (link C4).
- Caption: `No single right answer, but there is a right method. Vote.`
- Tags: `#ExamStrategy #TimeManagement #MockTest #SSC #NEET #Aspirants`
- CTA: default.

**C19 · Myth vs fact · Use mocks right**
- Hook: `"I scored low in a mock, I'm done." Myth.`
- Beats: (1) A practice test is a diagnosis, not a verdict. (2) Read the section split. (3) Fix 1 topic. (4) Retest that topic.
- Caption: `A low practice score is information. Use it.`
- Tags: `#Motivation #MockTest #ExamPreparation #UPSC #SSC #StudyTips`
- CTA: default.
- Safety: no promise that marks will rise.

**C20 · F4 · UPSC swap: when a guess is break-even**
- Hook: `UPSC-type marking: +2, -0.67. Is a blind guess worth it?`
- Beats: (1) 0.25×2 - 0.75×0.667 ≈ **0**. (2) One option cut ≈ **+0.22**. (3) So "elimination first" matters here more than anywhere.
- Caption: `Maths of guessing at 1/3 negative marking. Confirm marking in the official notification.`
- Tags: `#UPSC #UPSCPrelims #NegativeMarking #CivilServices #ExamStrategy #IAS`
- CTA: default.

**C21 · F8 · GA/Polity quiz**
- Hook: `5 Polity practice questions. Answers on slide 7.`
- Beats: questions on stable facts only (e.g. which Article covers Fundamental Duties: 51A), each labelled `Practice question (AI-written)`.
- Caption: `Score out of 5, comment it.`
- Tags: `#Polity #UPSC #SSC #GeneralAwareness #Quiz #PracticeQuestions`
- CTA: default.
- Safety: no current affairs unless checked against a dated official source. Static facts only.

**C22 · F9 · Weak-topic screen**
- Hook: `Score is not the useful number. This screen is.`
- Beats: demo results, then section chart, then weak/strong topics. Text: `Sample data`.
- Caption: `After every practice test: score, section-wise split, weak and strong topics. (Demo account, sample data.)`
- Tags: `#MockAnalysis #MockTest #ExamPreparation #SSCCGL #JEEMain #StudyApp`
- CTA: default.

**C23 · F3 · How to read a notification**
- Hook: `Notification out. 5 things to find before anything else.`
- Beats: eligibility, important dates, pattern + marking, syllabus, documents/admit-card instructions. Last slide: `Only the official site is final: [official site name]`.
- Caption: `Save for notification day. Always read the PDF on the official site.`
- Tags: `#ExamNotification #SSC #IBPS #UPSC #NTA #Aspirants`
- CTA: default.
- Safety: no dates or numbers unless copied from the official PDF, with the PDF linked.

**C24 · F1 · "Some A are B" trap**
- Hook: `All A are B. Some B are C. So some A are C?`
- Beats: (1) "Not necessarily." (2) Venn where C misses A. (3) Rule: no definite conclusion.
- Caption: `Syllogism: draw it, don't feel it.`
- Tags: `#Syllogism #Reasoning #BankingExams #SSC #LogicalReasoning #Aspirants`
- CTA: default (short).

**C25 · F10 · Error-log template**
- Hook: `Keep a mistake notebook like this.`
- Beats: one image with 4 columns: question, why wrong, rule, retest date.
- Caption: `Or let Meri galtiyan keep it for you: wrong answers from your practice tests, saved for re-practice.`
- Tags: `#StudyTips #MistakeLog #ExamPreparation #SSC #NEET #UPSC`
- CTA: default.

**C26 · F2 · First practice test: 5-step plan**
- Hook: `Taking your first practice test? Do it in this order.`
- Beats: (1) Exam-hour timing. (2) Phone on DND. (3) Mark-for-review policy. (4) Read the section split first, not the score. (5) Practise the wrong ones.
- Caption: `How to get the most out of one test.`
- Tags: `#MockTest #ExamStrategy #SSCCGL #IBPS #JEEMain #Aspirants`
- CTA: default.

**C27 · Recap · Top 5 mistakes of the month**
- Hook: `The 5 mistakes that got the most saves this month.`
- Beats: one slide per top post (pick by saves, Section 6).
- Caption: `Missed any? Swipe.`
- Tags: `#Revision #QuantTricks #Reasoning #SSC #BankingExams #Aspirants`
- CTA: default.

**S1 · Night before [lead exam] [date]**
- Hook: `Tomorrow is [lead exam]. 6-line checklist.`
- Beats: admit card + ID as per official instructions; reach early; no new topics; sleep; plan for the first 10 minutes; go easy on the guessing maths.
- Caption: `Forward this to one friend writing tomorrow. All the best.`
- Tags: `#[LeadExam] #ExamDay #AllTheBest #Aspirants #ExamTips`
- CTA: **none.** No selling the night before.

**S2 · Exam day [date]**
- Hook: `All the best to everyone writing [lead exam] today.`
- Beats: one static card. Nothing else.
- Caption: `Breathe. Read each question fully. Attempt what you know first.`
- CTA: none.

**S3 · Day after [date]**
- Hook: `Which section felt hardest yesterday?`
- Beats: poll (sections), then "What to do this week whatever the result."
- Caption: `No answer keys or memory-based questions here; wait for the official key.`
- CTA: default (soft).
- Safety: don't post "exam analysis", cut-off predictions or recalled questions.

**H1 · HOLD · For parents and teachers: olympiad practice (classes 6-10)**
- **HOLD until DPDP parental consent is resolved AND the class bank is "Ready".**
- Addressed only to parents/teachers on Facebook. Never Reels/Shorts aimed at children. Never boosted. No child's face, name or score.
- Copy (draft): `For parents and teachers of classes 6-10: ParikshaPro is adding olympiad-style practice tests. Questions are AI-written and cross-checked by a second AI; students can report a question. Not affiliated with any olympiad organiser. [Consent line: to be written after the DPDP decision.]`

---

## 5. Don't do

- No rank, marks or selection promises ("150+ guaranteed", "crack in 30 days"). The CCPA coaching-ad guidelines (Nov 2024) treat these as misleading [verify the current text].
- No fake urgency or scarcity ("last 2 hours", countdown timers, "only 50 seats"). We sell nothing, and false urgency is a listed dark pattern.
- No topper photos, marksheets or "our student got AIR __". We have no such students. Real ones would also need written consent.
- No other creators' clips, questions, notes or memes without written permission. No coaching-book scans. No recalled exam questions.
- No copyrighted music. Only platform-licensed in-app audio, or silence.
- No `#PYQ`, `#AIR` or exam-body handles. No logos of NTA, UPSC, SSC or IBPS.
- No fake accounts, bots, engagement pods, bought followers, or seeding our own comments.
- No posting in groups uninvited, no mass DMs, no cold DMs to students. Partners only, per [03](03-community-outreach.md).
- No content aimed at children. Olympiad stays HOLD.
- No "download on Play Store". No APK links until a public download page exists.
- No prices, "₹__ only", or "buy". Payments are off.
- No founder name, face, voice, phone or personal email, including in screen recordings (notification bar!).

---

## 6. Weekly review (Saturday, 20 minutes)

Fill one row per post in the content-log sheet. The numbers come from IG/FB Insights, YouTube
Studio and Telegram view counts.

| Post | Platform | Reach/views | Saves | Shares | Comments | Link taps (IG) | Verdict |
|---|---|---|---|---|---|---|---|

1. **Score = (saves + shares) ÷ reach.** Comments are a tiebreaker. Likes don't count.
2. **Repeat** the top 2 formats next week with new topics.
3. **Rework** the bottom 2 once with a new hook (first 2 seconds or slide 1). If it is weak twice, drop that format for a month.
4. **Read every comment** for topic requests, and add them to next Sunday's batch.
5. **Check app reality:** signups this week (admin `/analytics`, daily_signups) against your posting days. Funnel and SQL definitions are in [00-plan.md](00-plan.md). Don't credit a post with signups you can't trace.
6. **Fix errors first:** if anyone pointed out a wrong answer, correct it publicly within 24 h (pinned comment + edit) before posting anything new.
