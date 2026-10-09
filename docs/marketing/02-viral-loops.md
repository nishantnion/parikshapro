# ParikshaPro: viral loops (product-led growth)

Written 2026-10-10. Part of the marketing plan, see [00-plan.md](00-plan.md).
Content and posting are in [01-content-engine.md](01-content-engine.md). Groups and admins are in [03-community-outreach.md](03-community-outreach.md).
Nothing here is built yet. The tickets at the bottom are for an engineer. **Do not build from this doc without a PR per ticket** (CLAUDE.md workflow).

Legend: `[__]` unknown number, `[estimate]` my guess, `[verify]` check in code or prod first.

---

## 1. What exists today (verified)

| Piece | Reality |
|---|---|
| Referral code | Each user has a code (e.g. `PP1234`) in Profile with a Copy button |
| How a friend uses it | **Types it by hand at signup.** No link, no `?ref=` prefill, no WhatsApp button |
| Reward | Friend gets +2 tests (5 -> 7). Referrer gets +1 when the friend verifies email |
| Sharing | No share-result card, no challenge-a-friend, no study-group link |
| Link preview | No `og-image`, generic title/description, no robots.txt/sitemap. A shared link looks blank on WhatsApp |
| Landing | `/` redirects to login. No public exam pages |
| Minors | `rank_hidden` exists (school children hidden from top lists). Olympiad accounts are classes 6-10 |

**What this means:** today one happy user can spread the product only by typing a code into a chat. Every loop below removes a step from that.

---

## 2. Loop ideas: honest table

Impact is `[estimate]` for all rows. Nothing is measured yet.

| # | Idea | Effort | Impact | Engineer? | Main risks |
|---|---|---|---|---|---|
| A | Referral **link** with `?ref=` prefill + WhatsApp share button | S | H | Yes (T1) | Self-referral farming (T7) |
| B | OG preview image + proper title/description | S | M | Yes (T2) | None |
| C | Share-result card (exam, score %, section bars, brand) | M | H | Yes (T3) | Privacy (name/email on card), minors, bragging on fake scores |
| D | "Which topic cost you marks" card (variant of C) | S after C | M | Yes (T3) | Same as C. Must not imply official analysis |
| E | Challenge a friend (same paper, compare scores) | M-L | H | Yes (T4) | Minors, AI cost if the paper is regenerated, cheating via shared answers |
| F | Signup source capture ("How did you hear?" + utm) | S | Measurement, not growth | Yes (T5) | DPDP: optional, purpose-stated |
| G | Public exam pages (`/exams/<slug>`) with a sample question | M | M (slow, SEO) | Yes (T6) | Wrong claims about the exam pattern. Copy needs "confirm with official notification" |
| H | Streak / weekly progress share | S | L-M | Yes (T8) | Streak semantics: login vs test submit [verify] |
| I | Study-group / invite-your-batch link with a small private leaderboard | L | M-H | Yes (T9) | Minors, moderation, fake groups |
| J | Brand WhatsApp Channel + Telegram channel "question of the day" | S | M | **No** | Low reach until there are followers |
| K | User result screenshots (with written consent) | S | M | **No** | Consent, personal data, minors |
| L | Weekly aggregate post "most-missed topic among ParikshaPro [exam] students" | S | M | **No** (SQL) | Small n looks silly. Never imply All-India |
| M | "You reported, we fixed" weekly trust post | S | M (trust) | **No** | Needs real report data, never invented |

**Order I'd build:** T1 -> T2 -> T5 -> T7 -> T3 -> T6. T4/T8/T9 only once D7 return is measured and above [__] %.
Reason: A and B make every other channel work better, and F/T7 make it measurable and safe.

---

## 3. No-engineer loops (Rs 0, start now)

1. **Question of the day** on the brand WhatsApp Channel + Telegram channel (J).
   - One image: question from our own bank, labelled "AI-written practice question". Answer and solution the next day with a signup link.
   - Forwarding is native, so people share it for us. Never post into groups without admin permission (03).
2. **Referral code in every caption.** "Have a friend's ParikshaPro code? Type it at signup for +2 tests."
   - Optional **brand channel codes** (founder decision): one brand-owned account per channel (e.g. `reels@`, `reddit@` aliases) so its code acts as a channel tag.
     It is honest ("use code PPxxxx for 2 extra tests") and it doubles as attribution until T5 ships. **Exclude these accounts from all metrics and rankings**, and never let them take tests.
3. **User screenshots, consent only (K).**
   - Only when a user sends one on their own. Reply with a consent request: "Can we post this on ParikshaPro's pages? We will crop your name, email and photo. You can ask us to remove it any time."
   - Keep their written "yes" (email) on file. Crop all personal data. No olympiad or under-18 users at all.
   - Caption with facts only ("a ParikshaPro student's practice score"). No "topper", no rank claims, no edits to the numbers.
4. **Weekly aggregate insight (L).** From SQL, e.g. the topic with the lowest accuracy this week, **only if n >= [__] attempts**.
   Always say "among ParikshaPro students (n = [__])". Check that topic-level data can be pulled from `exam_attempts.answers` [verify].
5. **"You reported, we fixed" (M).** Weekly: "[__] questions reported, [__] corrected/removed." Use real counts from `question_flags`.
   It turns the AI-written weakness into a trust signal.
6. **Coaching teachers share their own code** with their (adult) batch. A teacher gets +1 per verified student, which is a small real incentive. Not for olympiad/school classes.

---

## 4. Anti-abuse notes

- **Self-referral farming:** throwaway emails each give the farmer +1 and the fake friend +2. OTP needs a working inbox, but disposable-mail sites exist.
  Every farmed test also costs us AI money.
  - Credit the referrer only when the referee **submits a first test** (not just email verify).
  - Lifetime cap on referrer bonus: [__] tests.
  - Block known disposable-email domains at signup (static list, no third-party lookup).
  - Flag (not auto-ban) bursts: one referrer getting > [__] referees in 24 h, for manual review.
- **Delete-and-re-signup:** account delete already writes an HMAC tag of the old email into a placeholder (`middleware/auth.js` `deletedEmailFor`), so `/register` can spot a returning address.
  [verify] that a returning address does **not** get fresh free tests or a referral bonus.
- **Do not** fingerprint devices or collect IMEI/contacts for anti-abuse. That is a DPDP/privacy problem bigger than the abuse.
- **Fake shared scores:** the card is generated server-side from the attempt, so users cannot edit numbers. Images can still be photoshopped, so never repost a card as proof of anything.
- **Spam:** share buttons open the user's own WhatsApp/Telegram with prefilled text. No auto-send, no contact upload, no "invite all".

---

## 5. Tickets (for engineers; do not build from here without a PR each)

Each ticket = one PR. Anything touching auth, user data or public endpoints needs `reviewer-security` (CLAUDE.md).
New columns need a migration file (prod runs `DB_SYNC=none`).

### T1: Referral link with `?ref=` prefill + share buttons
- **Why:** typing a code by hand is the biggest drop-off in the only loop we have.
- **Acceptance:**
  - Profile shows `https://parikshapro.in/register?ref=<code>` with Copy, WhatsApp (`wa.me/?text=`) and native Share (Web Share API) buttons.
  - `/register?ref=X` prefills the code field (still editable). An invalid code shows the existing error, not a crash.
  - Prefilled share text is honest, e.g. "I practise on ParikshaPro. Sign up with my link and get 2 extra free tests." No prices, no ranks.
  - Works on Android web and the Capacitor app (no Buy buttons involved).
- **Size:** S. **Depends on:** none.
- **Privacy/DPDP:** the link carries only the code, never the name or email. Hide the share buttons for olympiad/minor accounts (T10).

### T2: Link preview and crawl basics
- **Why:** a shared link today shows a blank card on WhatsApp/Telegram/FB.
- **Acceptance:**
  - `frontend/public/og-image.png` (1200x630, brand only, no person) + `og:`/`twitter:` meta in `index.html`.
  - Title/description: "ParikshaPro: timed practice papers with solutions and an AI Tutor" (no "full-length", no "All-India").
  - `robots.txt` (allow public pages, disallow `/dashboard`, `/admin`, `/api`) and `sitemap.xml` listing the public pages.
  - Facebook Sharing Debugger and a WhatsApp test both show the image.
- **Size:** S. **Depends on:** none.
- **Privacy:** none.

### T3: Share-result card (+ "topic that cost you marks" variant)
- **Why:** the results screen is the proudest (or most motivated) moment. Make it shareable.
- **Acceptance:**
  - "Share" button on the result page renders an image: exam name, score %, section bars, top weak topic, ParikshaPro brand + link.
  - **No name, email, photo, state or rank by default.** First name only if the user ticks it.
  - Label on the card: "Practice paper ([__] questions, AI-written)". No "mock rank", no "All-India".
  - Image is built from server data for that attempt, owned by the user only. Nothing is stored publicly unless the user shares it.
  - Hidden for olympiad attempts (`class_level` not null) and minor accounts (T10).
- **Size:** M. **Depends on:** T2 (link preview), T10.
- **Privacy/DPDP:** opt-in per share. No public URL that lists users' scores.

### T4: Challenge a friend (same paper)
- **Why:** a direct 1:1 loop with a reason to sign up ("beat my score").
- **Acceptance:**
  - After submit, "Challenge a friend" creates a link to the **same generated paper** (no new AI call).
  - The friend must sign up/log in. They see the challenger's score only after submitting.
  - Solutions are hidden from the challenger's share until the friend submits (stops answer-passing).
  - Uses the friend's free test balance as normal. Expire the link after [__] days.
- **Size:** M-L. **Depends on:** T1, T10. Check that reusing a `generated_exam_id` across users is safe [verify].
- **Privacy/DPDP:** shows the challenger's first name or "A friend" only. Off for olympiad/minors.

### T5: Signup source capture
- **Why:** without it we cannot rank channels (00 section 7).
- **Acceptance:**
  - New nullable columns on `users`: `signup_source` (enum-ish string), `utm_source`, `utm_campaign` (short strings) + migration file in `docs/migrations/`.
  - Register form: optional "How did you hear about us?" dropdown (YouTube, Instagram, Facebook, WhatsApp, Telegram, Reddit, Friend, Teacher/coaching, Google, Other).
  - `utm_*` from the landing URL is kept through to register (sessionStorage) and saved.
  - Admin `/analytics` adds signups-by-source for the last 30 days.
- **Size:** S. **Depends on:** none.
- **Privacy/DPDP:** optional, stated purpose ("helps us know where to reach students"). Add to the privacy policy text (legal review).

### T6: Public exam pages
- **Why:** something for Google to index and for a shared link to land on, instead of a login wall.
- **Acceptance:**
  - Prerendered/static `/exams/<slug>` for the lead exam(s) only (00 section 3): pattern summary, 1 sample AI-written question with solution, CTA "Start with 5 free tests".
  - Text: "Pattern as per our understanding, confirm with the official notification. Not affiliated with [exam body]."
  - Per-page title/description/OG. Added to `sitemap.xml`.
  - `/` shows a simple public landing for logged-out visitors (instead of redirecting to login).
- **Size:** M. **Depends on:** T2.
- **Privacy:** none. Do not list user names or scores on public pages.

### T7: Referral anti-abuse
- **Why:** the T1 link makes farming easier. Close it before promoting the link.
- **Acceptance:**
  - Referrer +1 is credited on the referee's first **submitted** attempt, not on email verify.
  - Lifetime referrer cap of [__], configurable by env (add to `.env.example` + DEPLOYMENT.md).
  - Disposable-email domain blocklist at register.
  - Returning (deleted) email gets no fresh free tests and no referral credit [verify current behaviour first].
- **Size:** S-M. **Depends on:** none. Ship **before or with** T1.
- **Privacy:** no device fingerprinting.

### T8: Streak / weekly progress share
- **Why:** gives a reason to come back and a small, safe thing to share.
- **Acceptance:**
  - Streak counts **days with a submitted test** (confirm and fix if it counts logins today [verify]).
  - Weekly card: tests done, accuracy trend, streak. Same privacy rules as T3.
- **Size:** S. **Depends on:** T3, T10.
- **Privacy:** same as T3.

### T9: Study group / invite-your-batch (later)
- **Why:** coaching batches and friend groups practise together. A private leaderboard gives them a reason to return.
- **Acceptance:** group link, max [__] members, group-only leaderboard, leave/delete group, admin can remove members. Adults only.
- **Size:** L. **Depends on:** T1, T7, T10, and D7 return measured above [__] %.
- **Privacy/DPDP:** members see display names only. No olympiad/minor accounts.

### T10: Minor-safe switch for all share features
- **Why:** classes 6-10 are children. DPDP verifiable parental consent is OPEN.
- **Acceptance:**
  - One helper `canShare(user, attempt)` returns false for olympiad attempts (`class_level` set) and for users whose target exams are olympiad-only.
  - All share/challenge/group UI checks it, and the server refuses share endpoints too.
  - Unit test for both cases.
- **Size:** S. **Depends on:** none. **Blocks:** T1 (button visibility), T3, T4, T8, T9.
- **Privacy/DPDP:** default is "off" when in doubt. Revisit after the legal answer.
