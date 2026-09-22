# ParikshaPro

AI-powered mock test platform for Indian competitive exams (JEE, NEET, UPSC, SSC, IBPS,
GATE, CAT, CUET, NDA, RRB). Solo-founder project, free-tier infrastructure.

## Stack

- **backend/** — Node 20, Express 4, Sequelize 6, MySQL (TiDB Cloud when hosted). Entry:
  `server.js`. Models: `models/index.js`. JWT auth, Razorpay payments, Gemini + Anthropic
  for question generation, node-cron jobs.
- **frontend/** — React 19, Vite 5, React Router 7, TanStack Query, axios. API client in
  `src/api/index.js`. Deployed as a static SPA.

## Commands

```bash
npm run install:all          # dono install
npm run dev:backend          # backend, port 5000
npm run dev:frontend         # frontend, port 3000 (proxies /api to 5000)
npm run seed                 # exam categories + admin user
npm run build:frontend       # production build
```

## Environments

| | Branch | Frontend | Backend | DB |
|---|---|---|---|---|
| Test | `staging` | Vercel | Northflank (free, always-on) | TiDB test cluster |
| Production | `master` | Vercel | Northflank (free, always-on) | TiDB prod cluster |

Setup, env vars aur troubleshooting: [DEPLOYMENT.md](DEPLOYMENT.md).

## Conventions

- Sequelize `underscored: true` — DB columns snake_case, model attributes bhi snake_case.
- Har naya env var `backend/.env.example` **aur** `DEPLOYMENT.md` ki table mein add karo.
- Production `DB_SYNC=none` par chalta hai — schema change deliberate hota hai, automatic nahi.
- Code style dense hai: single-line handlers, minimal abstraction. Aas-paas ka code padhkar
  usi style mein likho.
- Secrets sirf env vars mein. `VITE_*` sab kuch browser mein public hai.
- AI calls mehnge hain — `QuestionCache` use karo, loop ke andar LLM kabhi mat call karo.

## Team

Dus role-based agents `.claude/agents/` mein — roster aur workflow
[.claude/agents/README.md](.claude/agents/README.md) mein.
