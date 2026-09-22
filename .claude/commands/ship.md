---
description: Staging ko production par promote karo, verification ke saath
---

**devops-deploy** ke saath release chalao. Har gate par ruko — koi bhi fail ho to aage mat badho:

1. **Pre-flight**
   - `staging` aur `master` ka diff — exactly kya ja raha hai production par
   - Koi naya env var? Production par set hai? (`DEPLOYMENT.md` ki table se check)
   - Koi schema change? Agar haan, to `DB_SYNC` plan batao — prod `none` par chalta hai
   - Test environment abhi healthy hai? (`/api/health` curl karke dekho)
   - CI green hai?

2. **Confirm** — mujhe ye summary dikhao aur **mera "haan" lo**. Bina confirmation ke
   production par kuch mat bhejo.

3. **Promote** — `staging` ko `master` mein merge karo, push karo. Northflank (backend) aur
   Vercel (frontend) apne aap deploy karenge.

4. **Verify** — production `/api/health` curl karo, confirm karo `app_env: production` aa
   raha hai aur `uptime_s` reset ho chuka hai (matlab naya build chal raha hai). Frontend
   load karke ek core flow check karo.

5. **Report** — kya ship hua, health check ka actual output, aur rollback ka exact step
   (Northflank/Vercel dono previous deployment rakhte hain).

Agar kuch bhi toota — pehle rollback, baad mein debug. Production par hurried patch mat karo.
