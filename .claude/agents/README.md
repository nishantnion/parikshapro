# ParikshaPro — agent team

Dus specialized agents, do-do har role mein. `.claude/agents/*.md` mein defined hain.
Claude khud relevant agent uthata hai, ya aap naam lekar bol sakte ho:
*"dev-backend se ye fix karwao"*.

| Agent | Role | Kab use karo |
|---|---|---|
| `dev-backend` | Backend developer | Express routes, Sequelize models, auth, payments, AI, cron |
| `dev-frontend` | Frontend developer | React pages, exam UI, API integration, styling |
| `qa-functional` | Manual/exploratory QA | Release se pehle flows todna, bug reports |
| `qa-automation` | Test automation | Regression tests, CI test suite |
| `pm-product` | Product manager | Kya banana hai, PRD, scope, kya *nahi* banana |
| `pm-growth` | Growth/market PM | Users kaise laayein, pricing, competitors |
| `analyst-data` | Data analyst | SQL, funnels, retention, actual numbers |
| `analyst-business` | Business analyst | Unit economics, AI cost per test, break-even |
| `devops-deploy` | Deployment engineer | CI/CD, env config, staging → production |
| `devops-sre` | SRE / operations | Logs, incidents, uptime, performance, security |

## Kaam karne ka tarika

```
pm-product      → kya banana hai decide karta hai
dev-backend     → backend likhta hai        ⟷ ek dusre ka code review karte hain
dev-frontend    → frontend likhta hai       ⟷
qa-automation   → regression tests likhta hai
qa-functional   → test env par thok-bajaakar dekhta hai
devops-deploy   → staging par bhejta hai, phir production par
devops-sre      → deploy ke baad watch karta hai
analyst-data    → kya hua, numbers mein batata hai
analyst-business→ paisa ka ganit
pm-growth       → users aur revenue
```

## Slash commands

| Command | Kya karta hai |
|---|---|
| `/standup` | Repo ka current state — kya chal raha hai, kya toota hai, aaj kya karna chahiye |
| `/feature <idea>` | Poora pipeline: PM spec → dev → test → staging deploy |
| `/bugbash` | qa-functional test env par bugs dhoondhta hai, prioritized list deta hai |
| `/ship` | Staging ko production par promote karta hai, verification ke saath |

## Ye agents kya NAHI kar sakte

- **24/7 apne aap nahi chalte.** Ye tabhi kaam karte hain jab aap session chalu karke kaam
  dete ho. Recurring kaam chahiye to scheduled tasks set up karne padenge (bol dena).
- **Hosting accounts nahi bana sakte**, na card details daal sakte hain. Signup, card verify
  aur dashboard mein secrets paste karna aapko karna padega — agent aapko exact steps dega.
- **Cloud dashboards nahi padh sakte** jab tak aap API token na do. Logs abhi aapko paste
  karne padenge (ya CLI token do to khud padh lenge).
