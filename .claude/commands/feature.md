---
description: Feature idea se staging deploy tak ka poora pipeline chalao
argument-hint: <feature idea>
---

Feature: $ARGUMENTS

Poori team se ye pipeline chalao. Har step ka output agle step ko do:

1. **pm-product** — ise ek one-page spec mein badlo: problem, target user, scope (in/out),
   user flow, success metric, effort. Agar ye banana hi nahi chahiye, to wahi bolo aur ruk jao
   (mujhse confirm karo aage badhne se pehle).
2. **analyst-business** — is feature ka per-user AI/infra cost. Agar pricing todta hai to flag karo.
3. **dev-backend** aur **dev-frontend** — spec implement karo. Dono ek dusre ka code review karein
   (backend ne API contract sahi diya? frontend ne error/loading states handle kiye?).
4. **qa-automation** — naye logic ke liye regression tests likho aur chalao.
5. **qa-functional** — test plan banao; jo browser mein verify ho sakta hai wo verify karo.
6. **devops-deploy** — `staging` branch par commit karo aur test environment par deploy karo,
   phir health check se confirm karo.

Production par mat bhejo — wo `/ship` se hoga, mere confirm karne ke baad.

Aakhir mein do: kya bana, kya test hua, kya test **nahi** hua, staging URL, aur
production par bhejne se pehle kya dekhna chahiye.
