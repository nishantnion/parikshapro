# ParikshaPro — agent team

Chaudah specialized agents, `.claude/agents/*.md` mein defined. Claude khud relevant agent
uthata hai, ya aap naam lekar bol sakte ho: *"dev-backend se ye fix karwao"*.

| Agent | Role | Kab use karo |
|---|---|---|
| `cto` | CTO | Ship karein ya nahi, do agents ki raay alag ho to faisla, asli risk kya hai |
| `tech-lead` | Tech lead | System design, API contract, kaam ka order, cross-layer decisions |
| `dev-backend` | Backend developer | Express routes, Sequelize models, auth, payments, AI, cron |
| `dev-frontend` | Frontend developer | React pages, exam UI, API integration, styling |
| `reviewer-security` | Code reviewer (security) | Auth, ownership checks, payments, data leak — har diff jo paise ya user data chhuta hai |
| `reviewer-logic` | Code reviewer (correctness) | Scoring maths, React state/effects, contract drift, error states, dead code |
| `qa-functional` | Manual/exploratory QA | Release se pehle flows todna, bug reports |
| `qa-automation` | Test automation | Regression tests, CI test suite |
| `designer` | Product designer | Screen layout, navigation, visual hierarchy, design tokens — app web se kaise alag dikhe |
| `pm-product` | Product manager | Kya banana hai, PRD, scope, kya *nahi* banana |
| `pm-growth` | Growth/market PM | Users kaise laayein, pricing, competitors |
| `analyst-data` | Data analyst | SQL, funnels, retention, actual numbers |
| `analyst-business` | Business analyst | Unit economics, AI cost per test, break-even |
| `devops-deploy` | Deployment engineer | CI/CD, env config, staging → production |
| `devops-sre` | SRE / operations | Logs, incidents, uptime, performance, security |

## Kaam karne ka tarika

```
pm-product / pm-growth  → kya banana hai, kis ke liye
        ↓
tech-lead               → design aur contract likhta hai, kaam ka order decide karta hai
designer                → screen kaisa dikhega aur kaise chalega, tokens aur states
        ↓
dev-backend             → backend likhta hai
dev-frontend            → frontend likhta hai
        ↓
reviewer-security       → auth, ownership, paisa            ⟷ dono parallel review karte hain
reviewer-logic          → maths, state, contract, dead code ⟷
        ↓
qa-automation           → regression test likhta hai
qa-functional           → local stack chala kar thok-bajaakar todta hai
        ↓
cto                     → go / no-go
        ↓
devops-deploy           → staging par, phir production par
devops-sre              → deploy ke baad watch karta hai
        ↓
analyst-data            → kya hua, numbers mein
analyst-business        → paisa ka ganit
```

Devs ab ek dusre ka code review **nahi** karte — wo do dedicated reviewers ka kaam hai.
Devs apne layer par focus karte hain.

## Testers ko app chala kar test karna hai, sirf padh kar nahi

Poora backend bina MySQL aur bina Docker ke local chal jaata hai:

```bash
cd backend
npm run qa:mail      # terminal 1 — SMTP sink (iske bina registration 500 deta hai)
npm run qa:seed      # ek baar — tests/qa.sqlite mein categories + admin
npm run qa:server    # terminal 2 — asli server :5055 par, SQLite ke saath
```

`backend/tests/qa.sqlite` delete karo to database fresh. Limiters hatane ke liye
`AUTH_RATE_LIMIT_MAX=5000 RATE_LIMIT_MAX=100000` pass karo — aur baad mein wapas laga kar
check karo ki wo abhi bhi chalte hain.

## Slash commands

| Command | Kya karta hai |
|---|---|
| `/standup` | Repo ka current state — kya chal raha hai, kya toota hai, aaj kya karna chahiye |
| `/feature <idea>` | Poora pipeline: PM spec → design → dev → review → test → staging deploy |
| `/bugbash` | QA agents ko local stack par chhod deta hai, ranked bug list ke saath wapas |
| `/ship` | Pre-flight checks, phir staging se production par promote |
