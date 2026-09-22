---
description: Test environment par bug hunt — prioritized bug list ke saath
argument-hint: [flow to focus on, e.g. "exam player"]
---

Focus: ${ARGUMENTS:-saare critical flows}

**qa-functional** ko test environment par bhejo (production par bilkul nahi — URLs
`DEPLOYMENT.md` mein hain; Render ka backend sota hai, pehli request ~50s legi).

Priority order: exam player (timer, answer persistence, submit, negative marking) → auth
(login, token refresh, rate limit) → payments (Razorpay test mode) → AI generation →
results/analytics.

Har flow par browser console aur network tab dekho — silent 500 aur CORS errors kaam karte
hue UI ke peeche chhupte hain. 360px viewport par bhi test karo.

Phir mujhe do:

- **Blockers** (production par nahi ja sakta) — full repro steps ke saath
- **Major** (jald fix karna hai)
- **Minor** (baad mein)

Har bug: steps to reproduce, expected vs actual, evidence (console/network), aur suspected
file agar mil jaye. Fix mat karo — sirf dhoondo aur document karo.

Jo flow test nahi kar paye (env down, test account nahi hai), wo alag se list karo — chup
mat raho.
