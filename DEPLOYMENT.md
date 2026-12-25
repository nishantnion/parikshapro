# RankDesk (formerly ParikshaPro) — Deployment Guide (Test + Production)

Do alag-alag environments, dono permanently free tiers par. Sab kuch **Singapore region**
mein rakho — India se sabse kam latency.

## Architecture

| Layer | Test (staging) | Production |
|---|---|---|
| Frontend | Vercel project `parikshapro-test` → branch `staging` | Vercel project `parikshapro` → branch `master` |
| Backend | Northflank service `parikshapro-test-api` → branch `staging` | Northflank service `parikshapro-api` → branch `master` |
| Database | TiDB Cloud cluster `parikshapro-test` | TiDB Cloud cluster `parikshapro-prod` |
| Repo | `github.com/nishantnion/parikshapro` | same |

**Deploy flow:** push to `staging` → test env auto-deploy → test pass → merge `staging` → `master` → production auto-deploy.

## Free tier — honest limits

| Service | Free limit | Catch |
|---|---|---|
| Vercel Hobby | 100 GB bandwidth/month | Commercial use technically Pro-only; early stage ke liye theek |
| Northflank Sandbox | **2 services, always-on (koi sleep nahi)**, 1 DB, 2 cron jobs | Card verification chahiye; Sandbox chhota hai, teesri service = paid |
| TiDB Cloud Starter | 5 GiB storage, 50M RU/month, 5 clusters | MySQL 8 compatible (100% MySQL nahi), idle par cold start |

> **Koyeb ab option nahi hai** — Feb 2026 mein Mistral AI ne acquire kar liya aur free
> Starter tier naye users ke liye band kar diya. Northflank uski jagah use kar rahe hain,
> aur wo behtar hai: 2 services, dono always-on.

**Cron jobs sirf production par ON hain** (`ENABLE_CRON=true`). Test env par `false` —
warna reminder notifications test data par real users ko chale jayenge.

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

Ye 2 baar chalao (JWT_SECRET, JWT_REFRESH_SECRET) — har environment ke liye alag.

## Step 3 & 4 — Dono backends (Northflank)

Sandbox plan mein exactly 2 services milti hain — ek production, ek test. Dono same
tarike se banti hain, bas branch aur env vars alag:

1. [northflank.com](https://northflank.com) → **Sign up with GitHub** → card verify
   (Sandbox par charge nahi hota, sirf anti-abuse verification).
2. **Create Project** → naam `parikshapro` → region **Asia** (Singapore ke sabse paas).
3. **Create Service → Combined (build + deploy)**:

| Setting | Production | Test |
|---|---|---|
| Service name | `parikshapro-api` | `parikshapro-test-api` |
| Repository | `nishantnion/parikshapro` | same |
| Branch | `master` | `staging` |
| Build type | **Dockerfile** | Dockerfile |
| Dockerfile path | `/backend/Dockerfile` | `/backend/Dockerfile` |
| Build context | `/backend` | `/backend` |
| Port | `5000` (HTTP, public) | `5000` (HTTP, public) |
| Health check | `/api/health` | `/api/health` |
| Env vars | reference table, Production column | Test column |

4. Deploy. URL milega: `https://<service>--<project>--<org>.code.run`

> **Fallback:** card nahi dena chahte to test backend Render free par daal sakte ho —
> `render.yaml` repo mein already hai (**New → Blueprint**). Render 15 min idle par sota
> hai aur 750 instance-hours/month deta hai, isliye production ke liye theek nahi.

## Step 5 — Frontends (Vercel, 2 projects)

Dono projects same repo se, bas branch aur env var alag:

| Setting | Production project | Test project |
|---|---|---|
| Project name | `parikshapro` | `parikshapro-test` |
| Root directory | `frontend` | `frontend` |
| Production branch | `master` | `staging` |
| `VITE_API_URL` | `https://<prod-service-url>/api` | `https://<test-service-url>/api` |
| `VITE_SITE_URL` (optional) | public site URL, e.g. `https://www.rankdeskai.in` (no trailing slash). Khaali = `https://rankdeskai.in` | test site ka apna URL. Canonical link, share tags, `sitemap.xml`, `robots.txt` isse bante hain (build time, domain badalne par redeploy). Test site ko Google index na kare: Vercel test project par Deployment Protection rakho |
| `VITE_APK_URL` (optional) | `https://...` link to a hosted APK, or leave empty. When set, the landing page shows an "Android app" button in the hero and an App section, and an Android phone sees the app first | same, or empty |
| `VITE_PAYMENTS_LIVE` (optional) | `true` = web par kharidna khulta hai (buy buttons). Khaali / `false` = band (default). Backend ke `PAYMENTS_LIVE` ke saath hi `true` karo, Razorpay test-mode ka poora run hone ke baad. APK ke liye wahi naam ka GitHub repository variable | same, ya khaali |
| `VITE_MAINTENANCE` (optional) | `true` = poori website ki jagah "Launching soon" (countdown) page. Khaali / `false` / hata do = normal app (default) | same. Neeche "Under-construction page" dekho |
| `VITE_GOOGLE_CLIENT_ID` (optional) | Google OAuth *Web* client id (`...apps.googleusercontent.com`; public, secret nahi, client secret hota hi nahi). Set = Login/Register par "Continue with Google" button (web par Google ka button, Android app mein apna button; app ke liye wahi naam ka GitHub repository variable). Khaali = button nahi. Backend ke `GOOGLE_CLIENT_ID` jaisa hi; Google Cloud Console mein is client ke "Authorised JavaScript origins" mein site ka origin daalo. Build time: redeploy chahiye | same, par **alag** test client id (test site ka origin us client mein) |

Steps: [vercel.com](https://vercel.com) → GitHub se login → **Add New → Project** → repo import →
Root Directory = `frontend` → framework auto-detect (Vite) → env vars add → Deploy.
Dusre project ke liye: Settings → Git → **Production Branch** = `staging`.

> Vite env vars **build time** par bake hote hain. Badalne ke baad **redeploy** zaroori hai.

### Android APK (GitHub Actions) — Google sign-in ke liye settings

APK `.github/workflows/android.yml` se banta hai. Ye settings **GitHub repo → Settings → Secrets and variables → Actions** mein hain, poori procedure [docs/android-google-login.md](docs/android-google-login.md) mein:

| Naam | Kahan | Kya |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Variable | Wahi Web client id jo Vercel aur backend mein hai (public). Khaali = app mein Google button nahi |
| `ANDROID_KEYSTORE_BASE64` | **Secret** | `rankdesk.jks` ka base64, `android-keygen.yml` (ek baar chalao) se bani keystore. Dono secrets nahi to `master` par APK build fail hota hai (branch par try-out build random debug key se sign hota hai, Google sign-in nahi chalta); sirf ek secret ya `VITE_GOOGLE_CLIENT_ID` bina secrets ke bhi fail |
| `ANDROID_KEYSTORE_PASSWORD` | **Secret** | Us keystore ka password (store aur key ka same) |

### Under-construction page (domain set up hone tak)

`VITE_MAINTENANCE=true` par web build app ki jagah ek static "Launching soon" countdown page dikhata hai: koi router, login ya API call nahi chalti. Title `RankDesk: launching 1 January 2027`; description, share tags aur no-JavaScript text bhi wahi; sab public routes (`/pricing`, `/privacy` ...) wahi page dete hain aur `sitemap.xml` mein sirf home hai.

- **Chalu karna:** Vercel project → Settings → Environment Variables → `VITE_MAINTENANCE` = `true` → **Redeploy** (build time hai, bina redeploy kuch nahi badlega).
- **Launch / band karna:** `VITE_MAINTENANCE` hata do (ya `false` karo) → **Redeploy**. Is project mein jo bhi aur vars hain (`VITE_API_URL` ...) wahi rehne do.
- **Festive theme:** 25 Dec 2026 (IST) tak Christmas (snowfall, lights), 26 Dec 00:00 IST se New Year (confetti); apne aap badalta hai (`themeFor`, `frontend/src/lib/maintenance.js`). Preview ke liye URL par `?theme=xmas` ya `?theme=ny`.
- **Countdown:** page par 1 Jan 2027 00:00 IST tak ka timer chalta hai (`LAUNCH_AT`, `frontend/src/lib/maintenance.js`); date badalni ho to wahi ek line. Timer 0 par "Launching today" dikhata hai, page apne aap launch nahi hota: asli site ke liye `VITE_MAINTENANCE` hata kar redeploy karo.
- **Android app par asar nahi:** native app is flag ko ignore karta hai, even agar APK build mein set ho.
- Static hosting par page `200` ke saath aata hai (`503` nahi), isliye Google ise normal page ki tarah padh sakta hai. Launch par redeploy karte hi asli page wapas aa jata hai.

## Step 6 — Dono taraf ke URL jodo

Frontend deploy hone ke baad backend ka `FRONTEND_URL` update karo, warna CORS block karega:

- Northflank `parikshapro-api` (prod) → `FRONTEND_URL=https://parikshapro.vercel.app`
- Northflank `parikshapro-test-api` (test) → `FRONTEND_URL=https://parikshapro-test.vercel.app`

Extra origins chahiye to `CORS_EXTRA_ORIGINS` use karo (comma-separated). `FRONTEND_URL`
mein list mat daalo — password reset link aur emails usi se bante hain, toot jayenge.

## Step 7 — Tables banao aur seed karo

Pehli baar production par:

> **⚠️ `usage_counters` ek naya table hai, aur use deploy se PEHLE banana hai.**
> Production `DB_SYNC=none` par chalta hai, to ye apne aap nahi banega, aur uske bina
> pehla `POST /exams/:id/start` har user ke liye 500 dega. SQL aur poora kram
> [docs/migrations/README.md](docs/migrations/README.md) mein hai (`2026-10-quota.sql`).
> `DB_SYNC=alter` mat chalao: wo live tables ko rewrite karta hai.
> Table banne ke baad `SHOW INDEX FROM usage_counters` se confirm karo ki
> `(scope, metric, day)` ka unique index hai — quota ki atomicity usi par tiki hai.

> **Ye ho chuka hai** — dono TiDB clusters par schema sync aur seed local se chala diya gaya
> hai (17 tables + `usage_counters`, 11 exam categories, admin user, 5 sample contests). Neeche sirf reference
> ke liye hai, agar dobara karna pade.

1. Service ke env mein temporarily `DB_SYNC=alter` set karo → redeploy → logs mein
   `✅ Tables synced (alter)` dikhega → wapas `DB_SYNC=none` kar do.
2. Seed (exam categories + admin user) local se production DB par chalao:
   ```bash
   cd backend
   DB_HOST=gateway01.ap-southeast-1.prod.aws.tidbcloud.com DB_PORT=4000 DB_USER=xxx.root DB_PASSWORD=yyy DB_NAME=parikshapro DB_SSL=true npm run seed
   ```
3. Seed `admin@parikshapro.in / Admin@123` banata hai — **production par login karke password turant badlo.**

Test env par `DB_SYNC=alter` chhod sakte ho, wahan data throwaway hai.

## Step 8 — Monitoring

Northflank always-on hai, to jagaye rakhne wali jugaad ki zarurat nahi. Lekin alert phir
bhi chahiye — backend gire to pata chalna chahiye, students ke complain karne se pehle.

[uptimerobot.com](https://uptimerobot.com) (free) → **New Monitor** → HTTP(s) →
URL `https://<production-url>/api/health` → interval **5 minutes** → apna email daalo.

Ye sirf alerting ke liye hai, keep-alive ke liye nahi.

`/api/health` sirf process ke zinda hone ka check hai — DB ko touch nahi karta, isliye
ek dead database is se invisible rehta hai. `/api/health/deep` DB par `SELECT 1` chalata
hai (3s timeout) aur DB down hone par `503` deta hai. Ek dusra UptimeRobot monitor isi URL
par bhi laga do (`https://<production-url>/api/health/deep`) taaki DB outage bhi alert kare —
liveness monitor ko `/api/health` par hi rakho, wo cheap rehna chahiye.

## Step 9 — Razorpay webhooks

Razorpay Dashboard → Settings → Webhooks → har environment ke liye alag:

- Test: `https://<test-service-url>/api/payments/webhook` (test mode keys)
- Prod: `https://<production-url>/api/payments/webhook` (live mode keys)

Webhook secret ko dono jagah `RAZORPAY_WEBHOOK_SECRET` mein daalo.

## Step 10 — Custom domain (jab kharido)

Brand **RankDesk**, planned domain **rankdeskai.in** (abhi kharida nahi hai). `.in` ya `.com` ~₹700–900/year (Cloudflare Registrar, Namecheap, GoDaddy). Bare `rankdesk` wale domains aur YouTube handle `@rankdesk` dusron ke paas hain, isliye app ka naam "RankDesk" aur domain `rankdeskai.in`.

| Record | Name | Value | Kya milega |
|---|---|---|---|
| A / ALIAS | `@` | Vercel ka target | `rankdeskai.in` (Vercel mein `www` par redirect) |
| CNAME | `www` | Vercel ka target | `www.rankdeskai.in` — **primary** |
| CNAME | `test` | Vercel ka target | `test.rankdeskai.in` |
| CNAME | `api` | Northflank prod service ka target | `api.rankdeskai.in` |
| CNAME | `api-test` | Northflank test service ka target | `api-test.rankdeskai.in` |

Domain add karne ke baad (prod):

- Vercel: `VITE_API_URL=https://api.rankdeskai.in/api`, redeploy.
- Northflank: `FRONTEND_URL=https://www.rankdeskai.in`, `CORS_EXTRA_ORIGINS=https://rankdeskai.in,https://parikshapro.vercel.app` (purane `*.vercel.app` / `parikshapro.in` origin tab tak rakho jab tak purane links chalte hain).
- Purana API URL (`*.code.run`, `api.parikshapro.in`) chalta rehta hai: purane Android APK usi par bane hain. Use band mat karo.
- Frontend ke CSP (`vercel.json`) aur backend ke CSP mein `rankdeskai.in` entries pehle se hain, purani entries ke saath.

---

## Environment variables reference

| Variable | Test | Production |
|---|---|---|
| `NODE_ENV` | `production` | `production` |
| `APP_ENV` | `test` | `production` |
| `PORT` | `5000` | `5000` |
| `FRONTEND_URL` | test frontend URL | prod frontend URL |
| `ALLOW_VERCEL_PREVIEWS` | `true` | `false` |
| `ALLOW_LAN_ORIGINS` | `true` (mobile dev) | `false` |
| `CORS_EXTRA_ORIGINS` | khaali | khaali, ya domain ke baad `https://rankdeskai.in` (comma-separated) |
| `SERVE_FRONTEND` | `false` | `false` |
| `ENABLE_CRON` | `false` | `true` |
| `API_METRICS_ENABLED` | `true` | `true` (default; `false` = per-route metrics collector off. Needs `docs/migrations/2026-10-api-metrics.sql` applied, else flushes are dropped + logged and Admin > API Logs shows an error) |
| `API_METRICS_RETENTION_DAYS` | `40` | `40` (default; daily cron deletes older `api_metrics_hourly` rows; keep >= 30 for the 30-day view) |
| `DB_HOST` / `DB_PORT` | TiDB test | TiDB prod |
| `DB_NAME` | `parikshapro` | `parikshapro` |
| `DB_USER` / `DB_PASSWORD` | TiDB test creds | TiDB prod creds |
| `DB_SSL` | `true` | `true` |
| `DB_SYNC` | `alter` | `none` (pehli baar `alter`) |
| `DB_POOL_MAX` | `5` | `5` |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | test secrets | **alag** prod secrets. `JWT_SECRET` rotate karne par deleted-account email tags reset ho jaate hain — purane deleted emails dobara free tests/referral le sakte hain |
| `JWT_REFRESH_EXPIRES_IN` | **ab padha nahi jaata** | **ab padha nahi jaata** — refresh lifetime `routes/auth.js` ke `REFRESH_LONG` (60d, "Keep me signed in") / `REFRESH_SHORT` (1d) constants se aati hai. Northflank se delete kar do |
| `GEMINI_API_KEY` | same key chalega | same |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | same |
| `PAPER_QUESTIONS_CAP` | `15` | `15` — har non-olympiad paper itne questions par cap. **Khaali / unset = 15** ("no cap" nahi). **`0` = no cap**: har paper exam ka asli size (JEE Main 75, NEET 180, NDA 270 ...) sabke liye, free ya paid. Asli size 6-23 provider calls aur ~₹8-48 ka hai (15-question paper ke mukable kai guna) aur `GLOBAL_DAILY_AI` bhi jaldi bharta hai (23-call paper = 400 ka ~6%) — `0` tabhi lagao jab cost reconcile ho. Per-user daily limit nahi hai; purane `FREE_DAILY_CAP` / `FREE_QUESTIONS` / `PAID_QUESTIONS` / `TEST_MODE_QUESTIONS` ignore hote hain |
| `TRUST_PROXY` | `1` | `1` — kitne proxy hop app ke aage hain (Northflank ingress = 1). default `1` hi rakho. `2` tabhi jab Cloudflare aage ho **aur** seedha `*.code.run` origin sirf Cloudflare ki traffic accept kare (authenticated origin pulls / IP allow-list) — warna koi bhi seedha origin par X-Forwarded-For spoof karke saare rate limiter bypass kar sakta hai |
| `PAYMENT_RATE_LIMIT_MAX` | `20` | `20` — `/payments/create-order` aur `/verify` per user per minute |
| `START_RATE_LIMIT_MAX` | `10` | `10` — `POST /exams/:id/start` (paper generation) per user per minute; per-user daily cap hat gaya hai, ye uski jagah per-minute bound hai |
| `GLOBAL_DAILY_AI` | `400` | `400` — provider requests/day across all users; at the ceiling generation stops, nothing else does |
| `FALLBACK_DAILY_PAISE` | `5000` | `5000` — ₹50/day ceiling on the Claude fallback |
| `OLYMPIAD_BUILD_MAX` | `20` | `20` — questions one `POST /api/admin/bank/build` may ask for (hard ceiling 40); provider calls per build = ceil(n/10) x 2 |
| `OLYMPIAD_BUILD_DAILY_CAP` | `10` | `10` — bank builds per day across all admins; each also draws from `GLOBAL_DAILY_AI` and any Claude verification from `FALLBACK_DAILY_PAISE` |
| `OLYMPIAD_FLAG_SUSPEND_AT` | `2` | `2` — flags from distinct students who **answered** the question that auto-suspend an approved bank question |
| `OLYMPIAD_AUTO_APPROVE` | `false` | `true` only if you accept AI-verified questions without a human read: a draft that passes structure checks, is not a duplicate AND whose answer key the second model (Claude) reproduces cold is stored as `approved`. Builds with `allow_unverified` never auto-approve. Safety net: student flags auto-suspend a question (`OLYMPIAD_FLAG_SUSPEND_AT`), and the admin bank screen still lists everything. Needs both `GEMINI_API_KEY` and `ANTHROPIC_API_KEY`. |
| `BANK_BUILD_RATE_LIMIT_MAX` | `3` | `3` — per-user, per-minute limit on `POST /api/admin/bank/build` |
| `BANK_ADMIN_RATE_LIMIT_MAX` | `120` | `120` — per-user, per-minute limit on the other admin bank routes (list, approve, reject, flags) |
| `AI_CHUNK_SIZE` | `15` | same |
| `AI_MAX_PARALLEL` | `5` | same |
| `ANTHROPIC_API_KEY` | same | same |
| `RAZORPAY_KEY_ID` / `_SECRET` | `rzp_test_*` | `rzp_live_*` |
| `RAZORPAY_WEBHOOK_SECRET` | webhook ka secret | webhook ka secret — **set karna zaroori hai**, warna `/api/payments/webhook` 503 dega |
| `PAYMENTS_LIVE` | `false` | `false` — frontend ke `VITE_PAYMENTS_LIVE` ka backend jodi; dono saath set karo. `true` hone tak free tests ka 30-din expiry **enforce nahi** hota. `true` karne se pehle docs/migrations/README.md ka go-live `UPDATE` chalao |
| `ALLOW_MOCK_PAYMENTS` | `false` | `false` — sirf local machine par `true`, ye bina payment ke plan activate karta hai |
| `GST_RATE` | `0` | `0` — decimal (`0.18` = 18%), 0 to 0.28, anything else falls back to 0. Keep `0` until the business is GST-registered: at 0 customers pay the listed price (₹19/59/89/299/699) and receipts carry no GST line. Set it only after registration; orders already created keep their amount. **Before setting it above 0, switch tax to paise rounding (see `backend/utils/tax.js`)** — totals are whole-rupee rounded today (₹59 at 18% charges ₹70, an ₹11 tax line), so the receipt prints the GST amount without a percentage. A bad value logs an ERROR at boot and charges no GST |
| `EMAIL_*` | Gmail app password | Gmail app password |
| `SUPPORT_EMAIL` | `support@rankdeskai.in` (default, optional) | `support@rankdeskai.in` — har email ke footer mein "help ke liye likho" address. Ek real, padhi jaane wali mailbox honi chahiye |
| `TEST_MAIL_TO` | (optional) a mailbox you read | same — Admin > System > "Send test mail" yahan bhejta hai. Ek hi address (comma/space nahi); khaali = admin ka apna email. Galat value par kuch nahi bhejta (`bad_test_mail_to`) |
| `GOOGLE_CLIENT_ID` | (optional) wahi Web client id jo frontend ke `VITE_GOOGLE_CLIENT_ID` mein hai. Public value, secret nahi. Khaali = `POST /api/auth/google` 503 "Google sign-in is not set up" deta hai. **Pehle** `docs/migrations/2026-10-google-login.sql` chalao (test cluster pehle, code deploy se pehle) | same, test client id |
| `FCM_PROJECT_ID` | Firebase project id (not secret) | same |
| `FCM_CLIENT_EMAIL` | service-account email (not secret) | same |
| `FCM_PRIVATE_KEY` | service-account private key — **secret**, from the Firebase service-account JSON (Project settings → Service accounts → Generate new private key), **not** `google-services.json`; newlines as literal `\n`, unescaped on read | same — any of these three unset means push silently no-ops, nothing else breaks |
| `RANK_MIN_ATTEMPTS` | `1` — kam se kam itne submitted tests ke baad hi student rank hota hai | `1` (2 karne se ek lucky test se rank nahi banta) |
| `ADMIN_PASSWORD` | sirf `npm run seed` padhta hai. Local/QA par default hai | **zaroori, 12+ characters.** Production mein koi default nahi — set na ho to seed fail hota hai. Pehle `Admin@123` hardcoded tha aur frontend bundle mein bhi chhapa hua tha |

### Push notifications kaam kar rahe hain ya nahi — kaise dekhein

Push har jagah best-effort hai: `notify()` use await nahi karta aur error nigal
jaata hai, isliye galat key aur "kisi ne app install hi nahi kiya" — dono bahar
se bilkul ek jaise dikhte hain. Admin account se:

```bash
curl -H "Authorization: Bearer <admin-jwt>"   https://<backend>/api/admin/push/status
```

| Jawab | Matlab |
|---|---|
| `configured: false` | Teeno `FCM_*` vars mein se **kam se kam ek** missing hai. `project_id_set` / `client_email_set` / `private_key_set` batate hain kaunsa. Set karke service restart karo. |
| `private_key_pem_ok: false` | `FCM_PRIVATE_KEY` PEM jaisa nahi hai, ya uski newlines collapse ho gayi hain. Do aam galtiyan: `google-services.json` paste kar dena service-account JSON ki jagah, ya secrets UI mein paste karte waqt `
` khatam ho jaana. Dobara paste karo. |
| `token_exchange: "failed"` | Vars hain par Google ne credentials reject kiye. `error` field asli wajah batata hai (jaise `Invalid JWT Signature`, ya `account not found` — matlab service account delete ho chuka hai). |
| `token_exchange: "ok"`, `device_tokens.total: 0` | Server bilkul theek hai — kisi device ne register hi nahi kiya. Ya APK push feature se pehle ka hai, ya har device par notification permission deny hui. |
| `token_exchange: "ok"`, `device_tokens.total > 0` | Sab theek. `POST /api/admin/push/test` apne hi devices par asli push bhejta hai. |

`/push/test` ka jawab `sent`, `pruned` aur `failed` deta hai. `sent: 0` ke saath
`failed` mein har token ka FCM status aata hai — isi ke bina "push nahi aaya" ka
koi jawab nahi milta tha.

Private key aur client email kabhi response mein nahi aate. `token_exchange` aur
`error` strings hain; `error` Google ka apna jawab hai, 300 chars par capped, aur
agar usme kabhi credential material dikhe to use redact kar diya jaata hai.

### Schema changes — `docs/migrations/` mein reviewed SQL, `DB_SYNC=alter` nahi

Production `DB_SYNC=none` par chalta hai, to naye table / column apne aap nahi bante.
`DB_SYNC=alter` live tables ko models ke hisaab se **rewrite** karta hai aur jo column
use nahi pehchanta use badal ya hata sakta hai — isliye additive badlav ke liye ye
galat tool hai. Har badlav ek SQL file hai, **code deploy karne se pehle** haath se chalao.

Poori list, order, aur "skip kiya to kya tootega" — [docs/migrations/README.md](docs/migrations/README.md).

Sabse zaroori: **`2026-10-quota.sql`**. Iske bina pehla `POST /exams/:id/start` hi
har user ke liye 500 dega. Boot par server khud
`[schema] Table for UsageCounter is missing` log karta hai.

**`2026-10-admin-audit.sql` — `feat/admin-audit` deploy karne se PEHLE test cluster par, phir
prod par chalao.** Iske bina admin ke role / plan / credits / is_verified wale `PATCH
/api/admin/users/:id` **500** denge aur kuch change nahi karenge (fail closed: audit row nahi
= change nahi). Contest, forum, bank, flag, broadcast, mentors ke writes chalte rahenge, bas
error log hoga. Boot par server `[schema] Table for AdminAuditLog is missing` log karta hai.
Naya env var koi nahi.

**`2026-10-free-expiry.sql` — `feat/pricing-v2` deploy karne se PEHLE test cluster par, phir prod par
chalao.** Pehla statement `users.free_tests_expire_at` column banata hai; iske bina **har
authenticated route 500** dega (login bhi — model har user load par ye column select karta hai).
Doosra statement (data) maujooda free users ko `NOW() + 30 DAY` deta hai taaki beta users deploy
hote hi kat na jaayein; `NULL` ka matlab "expiry nahi". Free tests registration ke 30 din baad
expire hote hain. Pack ke tests pack ki validity (plan_expiry: 30/90/365 din) tak valid hain, uske baad bache hue tests expire (`utils/packTests.js`, schema change nahi, naya env var nahi).

**`2026-10-plan-plus.sql` — bhi deploy se PEHLE.** `users.plan_type` ENUM mein `'plus'` (Monthly Plus) jodta hai, ek `ALTER`. Iske bina Monthly Plus kharidna payment ke baad plan write par fail hoga. Naya env var koi nahi.

Switches (`app_settings`): contests aur mentorship dono default **band** hain, aur row na
ho ya DB na mile to bhi **band** maane jaate hain — kabhi galti se live nahi hote.
Chalu karna ek statement hai, redeploy nahi, ~60 second mein asar:

```sql
UPDATE app_settings SET `value` = 'true' WHERE `key` = 'contests_enabled';
UPDATE app_settings SET `value` = 'true' WHERE `key` = 'mentorship_enabled';
```

## Troubleshooting

| Symptom | Wajah |
|---|---|
| Frontend par network error, console mein CORS | Backend ka `FRONTEND_URL` frontend URL se match nahi kar raha (trailing slash hata do) |
| `ECONNREFUSED` / `Access denied` deploy logs mein | `DB_SSL=true` missing, ya TiDB password galat |
| Pehli query slow (~2-3 sec) | TiDB Starter ka cold start — normal, app server nahi sota |
| Reminder push nahi aa rahe | `ENABLE_CRON=true` hai? Service logs mein `⏱️ Cron jobs enabled` dikha? |
| Uploads redeploy ke baad gayab | Container disk ephemeral hai — Cloudinary/S3 par shift karna padega |
| Razorpay webhook fail | Webhook URL galat env par point kar raha, ya secret mismatch |

## Kharcha kab shuru hoga

Ye setup permanently free hai. Paise tab lagenge jab:
- TiDB 5 GiB storage ya 50M RU/month cross ho (hazaaron active users ke baad)
- Vercel 100 GB bandwidth cross ho
- Northflank Sandbox ki 2-service limit cross ho, ya service ko zyada RAM chahiye ho

Us stage par sabse sasta upgrade: Hetzner CPX11 VPS (~₹450/month) par dono env +
apna MySQL — ya Oracle Cloud Always Free ARM VM (free, lekin khud maintain karna padega).
