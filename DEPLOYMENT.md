# ParikshaPro — Deployment Guide (Test + Production)

Do alag-alag environments, dono permanently free tiers par. Sab kuch **Singapore region**
mein rakho — India se sabse kam latency.

## Architecture

| Layer | Test (staging) | Production |
|---|---|---|
| Frontend | Vercel project `parikshapro-test` → branch `staging` | Vercel project `parikshapro` → branch `master` |
| Backend | Render free web service → branch `staging` | Koyeb free service → branch `master` |
| Database | TiDB Cloud cluster `parikshapro-test` | TiDB Cloud cluster `parikshapro-prod` |
| Repo | `github.com/nishantnion/parikshapro` | same |

**Deploy flow:** push to `staging` → test env auto-deploy → test pass → merge `staging` → `master` → production auto-deploy.

## Free tier — honest limits

| Service | Free limit | Catch |
|---|---|---|
| Vercel Hobby | 100 GB bandwidth/month | Commercial use technically Pro-only; early stage ke liye theek |
| Koyeb free | 1 service, 512 MB RAM, 0.1 vCPU | 1 ghante idle ke baad sleep — uptime pinger se awake rakhenge |
| Render free | 750 instance-hours/month, 512 MB | 15 min idle ke baad sleep, wapas jaagne mein ~50 sec |
| TiDB Cloud Starter | 5 GiB storage, 50M RU/month, 5 clusters | MySQL 8 compatible (100% MySQL nahi), idle par cold start |

Isliye **cron jobs sirf production par ON hain** (`ENABLE_CRON=true`). Test instance sota
rehta hai, to uspar cron `false` — warna reminder emails random time par fire honge.

---

## Step 1 — Database (TiDB Cloud)

1. [tidbcloud.com](https://tidbcloud.com) par Google se sign up (card nahi chahiye).
2. **Create Cluster** → plan **Starter** → region **Singapore (ap-southeast-1)** → naam `parikshapro-prod`.
3. Wahi dohrao → naam `parikshapro-test`.
4. Har cluster mein **Connect** → *Connect With* = **General** → ye note karo:
   - Host: `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`
   - Port: `4000`
   - User: `xxxxxxx.root`
   - Password: **Generate Password** dabao, turant copy karo (dobara nahi dikhega)
5. **SQL Editor** mein dono clusters par chalao:
   ```sql
   CREATE DATABASE parikshapro;
   ```

> TiDB TLS ke bina connect nahi hone deta — isiliye `DB_SSL=true` zaroori hai.

## Step 2 — Secrets generate karo

Test aur production ke liye **alag-alag** secrets banao:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Ye 3 baar chalao (JWT_SECRET, JWT_REFRESH_SECRET, ADMIN_SECRET) — har environment ke liye alag.

## Step 3 — Production backend (Koyeb)

1. [koyeb.com](https://www.koyeb.com) → GitHub se sign up → card verify (charge nahi hota).
2. **Create Service** → **GitHub** → repo `nishantnion/parikshapro` → branch `master`.
3. Builder: **Dockerfile**, Dockerfile location `backend/Dockerfile`, work directory `backend`.
4. Instance: **Free (nano)**, region **Singapore**, port **5000**, health check path `/api/health`.
5. Environment variables — neeche wali reference table, Production column.
6. Deploy. URL milega: `https://parikshapro-<org>.koyeb.app`

## Step 4 — Test backend (Render)

1. [render.com](https://render.com) → GitHub se sign up.
2. **New → Blueprint** → repo select karo → Render repo ka `render.yaml` padhega.
3. Jo secrets maange (`sync: false` wale), Test column ki values daalo.
4. Deploy. URL: `https://parikshapro-test-api.onrender.com`

> Blueprint use nahi karna? **New → Web Service**, root directory `backend`,
> build `npm ci`, start `node server.js`, plan Free — aur env vars manually.

## Step 5 — Frontends (Vercel, 2 projects)

Dono projects same repo se, bas branch aur env var alag:

| Setting | Production project | Test project |
|---|---|---|
| Project name | `parikshapro` | `parikshapro-test` |
| Root directory | `frontend` | `frontend` |
| Production branch | `master` | `staging` |
| `VITE_API_URL` | `https://<koyeb-url>/api` | `https://parikshapro-test-api.onrender.com/api` |
| `VITE_RAZORPAY_KEY` | `rzp_live_...` | `rzp_test_...` |

Steps: [vercel.com](https://vercel.com) → GitHub se login → **Add New → Project** → repo import →
Root Directory = `frontend` → framework auto-detect (Vite) → env vars add → Deploy.
Dusre project ke liye: Settings → Git → **Production Branch** = `staging`.

> Vite env vars **build time** par bake hote hain. Badalne ke baad **redeploy** zaroori hai.

## Step 6 — Dono taraf ke URL jodo

Frontend deploy hone ke baad backend ka `FRONTEND_URL` update karo, warna CORS block karega:

- Koyeb (prod) → `FRONTEND_URL=https://parikshapro.vercel.app`
- Render (test) → `FRONTEND_URL=https://parikshapro-test.vercel.app`

Comma se multiple origins bhi chalte hain: `https://a.vercel.app,https://parikshapro.in`

## Step 7 — Tables banao aur seed karo

Pehli baar production par:

1. Koyeb env mein temporarily `DB_SYNC=alter` set karo → redeploy → logs mein
   `✅ Tables synced (alter)` dikhega → wapas `DB_SYNC=none` kar do.
2. Seed (exam categories + admin user) local se production DB par chalao:
   ```bash
   cd backend
   DB_HOST=gateway01.ap-southeast-1.prod.aws.tidbcloud.com DB_PORT=4000 DB_USER=xxx.root DB_PASSWORD=yyy DB_NAME=parikshapro DB_SSL=true npm run seed
   ```
3. Seed `admin@parikshapro.in / Admin@123` banata hai — **production par login karke password turant badlo.**

Test env par `DB_SYNC=alter` chhod sakte ho, wahan data throwaway hai.

## Step 8 — Production ko jagaye rakho

Koyeb free 1 ghante idle par sleep karta hai, aur sota hua server cron nahi chalata.

[uptimerobot.com](https://uptimerobot.com) (free) → **New Monitor** → HTTP(s) →
URL `https://<koyeb-url>/api/health` → interval **5 minutes**.

Bonus: backend down ho to email alert bhi mil jayega. Test env par pinger mat lagana —
Render ke 750 free hours khatam ho jayenge.

## Step 9 — Razorpay webhooks

Razorpay Dashboard → Settings → Webhooks → har environment ke liye alag:

- Test: `https://parikshapro-test-api.onrender.com/api/payments/webhook` (test mode keys)
- Prod: `https://<koyeb-url>/api/payments/webhook` (live mode keys)

Webhook secret ko dono jagah `RAZORPAY_WEBHOOK_SECRET` mein daalo.

## Step 10 — Custom domain (jab kharido)

`.in` ya `.com` ~₹700–900/year (Cloudflare Registrar, Namecheap, GoDaddy).

| Record | Name | Value | Kya milega |
|---|---|---|---|
| CNAME | `@` / `www` | Vercel ka target | `parikshapro.in` |
| CNAME | `test` | Vercel ka target | `test.parikshapro.in` |
| CNAME | `api` | Koyeb ka target | `api.parikshapro.in` |
| CNAME | `api-test` | Render ka target | `api-test.parikshapro.in` |

Domain add karne ke baad `FRONTEND_URL` aur `VITE_API_URL` dono update karke redeploy karo.

---

## Environment variables reference

| Variable | Test (Render) | Production (Koyeb) |
|---|---|---|
| `NODE_ENV` | `production` | `production` |
| `APP_ENV` | `test` | `production` |
| `PORT` | Render khud deta hai | `5000` |
| `FRONTEND_URL` | test frontend URL | prod frontend URL |
| `ALLOW_VERCEL_PREVIEWS` | `true` | `false` |
| `SERVE_FRONTEND` | `false` | `false` |
| `ENABLE_CRON` | `false` | `true` |
| `DB_HOST` / `DB_PORT` | TiDB test | TiDB prod |
| `DB_NAME` | `parikshapro` | `parikshapro` |
| `DB_USER` / `DB_PASSWORD` | TiDB test creds | TiDB prod creds |
| `DB_SSL` | `true` | `true` |
| `DB_SYNC` | `alter` | `none` (pehli baar `alter`) |
| `DB_POOL_MAX` | `5` | `5` |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | test secrets | **alag** prod secrets |
| `GEMINI_API_KEY` | same key chalega | same |
| `ANTHROPIC_API_KEY` | same | same |
| `RAZORPAY_KEY_ID` / `_SECRET` | `rzp_test_*` | `rzp_live_*` |
| `EMAIL_*` | Gmail app password | Gmail app password |
| `ADMIN_SECRET` | test secret | **alag** prod secret |

## Troubleshooting

| Symptom | Wajah |
|---|---|
| Frontend par network error, console mein CORS | Backend ka `FRONTEND_URL` frontend URL se match nahi kar raha (trailing slash hata do) |
| `ECONNREFUSED` / `Access denied` deploy logs mein | `DB_SSL=true` missing, ya TiDB password galat |
| Pehli request 50 sec leti hai | Render free ka cold start — normal |
| Reminder emails nahi aa rahe | `ENABLE_CRON=true` hai? UptimeRobot pinger chal raha hai? |
| Uploads redeploy ke baad gayab | Container disk ephemeral hai — Cloudinary/S3 par shift karna padega |
| Razorpay webhook fail | Webhook URL galat env par point kar raha, ya secret mismatch |

## Kharcha kab shuru hoga

Ye setup permanently free hai. Paise tab lagenge jab:
- TiDB 5 GiB storage ya 50M RU/month cross ho (hazaaron active users ke baad)
- Vercel 100 GB bandwidth cross ho
- Ya aap Render/Koyeb ka sleep hatana chaho (~$5–7/month per service)

Us stage par sabse sasta upgrade: Hetzner CPX11 VPS (~₹450/month) par dono env +
apna MySQL — ya Oracle Cloud Always Free ARM VM (free, lekin khud maintain karna padega).
