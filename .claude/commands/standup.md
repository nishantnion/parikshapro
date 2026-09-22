---
description: Daily standup — repo state, kya toota hai, aaj kya karna chahiye
---

Ek short standup do. Pehle facts jama karo, phir report karo:

1. `git log --oneline -10`, `git status`, current branch, aur `staging` vs `master` ka diff
2. Koi TODO/FIXME jo naye commits mein aaya ho
3. Dono environments ka health: `/api/health` curl karo (URLs `DEPLOYMENT.md` mein)
4. CI ka latest status agar GitHub Actions configured hai

Phir exactly ye format mein report karo — chhota rakho:

**Kal se ab tak:** kya change hua
**Environments:** test / production ka status (verified, guess nahi)
**Toota hua:** kuch red hai to wo, warna "kuch nahi"
**Aaj ke liye top 3:** ranked, har ek ke saath kaun sa agent karega

Agar kuch verify nahi kar paye (env down, URL nahi pata), to wo bolo — maan mat lo.
