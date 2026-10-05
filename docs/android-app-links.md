# Android App Links

A link in an email (`https://parikshapro.vercel.app/dashboard`) opens the same screen **inside the
Android app** when it is installed, and the website otherwise. Email clients such as Gmail do not
follow custom schemes, so this uses verified `https` links, not `in.parikshapro.app://`.

## How it works

1. **The manifest claims the links.** `frontend/android/app/src/main/AndroidManifest.xml` has an
   `<intent-filter android:autoVerify="true">` on `MainActivity` for `https://parikshapro.vercel.app`.
   Paths are **exact** (`android:path`), so `/dashboard` does not also catch `/dashboard-anything`.
   Only `/results/` and `/roadmap/` use `pathPrefix`, because only those routes take a parameter.
   Claimed: `/`, `/dashboard`, `/results`, `/my-tests`, `/schedule`, `/test-instructions`,
   `/verify-email`, `/notifications`, `/rankings`, `/roadmap`, `/study`, `/mentors`, `/forum`,
   `/results/...`, `/roadmap/...`.
   Not claimed, so they stay in the browser: `/privacy`, `/terms`, `/refund`, `/contact`, `/about`,
   `/pricing`, `/api`, `/billing`, `/admin`, `/reset-password`, `/login`.
2. **Android verifies the claim.** At install it fetches
   `https://parikshapro.vercel.app/.well-known/assetlinks.json` and checks that the SHA-256 of the
   certificate the APK is signed with is listed there. The file lives in
   `frontend/public/.well-known/assetlinks.json`; `frontend/vercel.json` serves it as
   `application/json`. Vercel serves real files before the SPA rewrite, so it is not swallowed by
   `index.html`, and it must never redirect.
3. **The app routes the link.** `frontend/src/native.js` listens for `appUrlOpen` (app already
   running; `launchMode="singleTask"` reuses it) and calls `App.getLaunchUrl()` (cold start).
   `frontend/src/lib/deepLink.js` is the allow-list: https only, host in `APP_LINK_HOSTS`, the
   whole path in `APP_LINK_EXACT` or under `APP_LINK_PREFIXES`, every segment `[A-Za-z0-9_-]`, no
   `%`, no `\`, no `//`. Anything else is ignored. `/results` has no screen of its own (the app has
   `/results/:id` only), so it is mapped to `/my-tests` (`APP_LINK_ALIASES`). The result is opened
   with a full navigation, exactly like a push-notification tap, and is skipped while `/exam` is
   open. `npm run test:deeplink` also reads the manifest and fails if its paths and the mapper's
   lists drift apart.
4. **A signed release build.** Verification only works if the APK is signed with the key whose
   fingerprint is in `assetlinks.json`. See below.

## The signing key

The app is signed with a **release keystore** we generated for this purpose: RSA 4096, alias
`parikshapro-release`, CN=ParikshaPro, valid 30 years, a random 40-character password, PKCS12
(one password for the store and the key). It is **not** the Android debug key, and the keystore is
never committed (`*.keystore`, `*.jks`, `*.p12`, `*.pem`, `*.b64`, `keystore.properties` are
git-ignored).

Fingerprint in `assetlinks.json` (this is public; it is a hash of the certificate):

```
C7:B5:2B:BF:7B:EE:11:F5:95:1D:A4:D2:BC:05:17:5E:2B:E0:EA:37:7C:A1:6A:B4:C0:4D:40:01:EA:5D:2D:FF
```

### Who holds it, and back it up

- The keystore file and its password exist in exactly two places that matter: the GitHub
  environment `android-signing` (as secrets, write-only there) and **your own backup**. GitHub
  cannot show a secret back to you, so the CI copy is not a backup.
- **Back up both now**: the keystore file (or its base64) in a password manager attachment or an
  encrypted drive, and the password in the password manager. Keep them apart from each other.
- **If the keystore or password is lost**, nothing breaks for installed apps, but we can never
  sign an update again. Every tester must uninstall and reinstall a build signed with a new key,
  the fingerprint in `assetlinks.json` must be replaced, and once the app is on Google Play, a lost
  upload key means a support request to Google to reset it. If it **leaks**, treat it as a
  compromise: generate a new key, replace the secrets and the fingerprint, and reinstall.
- Do not paste the password into chat, tickets, or CI logs. The workflow only passes it through
  `env`.

### How CI uses it

`.github/workflows/android.yml` has two jobs, never both on one run:

- **`release`** runs on master only and declares `environment: android-signing`. The
  environment holds the secrets and is restricted to the `master` branch, so a branch or a PR can
  never read them. It decodes the keystore to the runner's temp dir (outside the checkout,
  `umask 077`), runs `./gradlew assembleRelease`, and an `if: always()` step deletes the file.
  `frontend/android/app/build.gradle` reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` from the environment; with any unset it signs nothing
  and changes nothing. If the secrets are not set, this job builds the **debug** APK instead
  (App Links will not verify) so CI never breaks.
- **`debug`** runs for Run workflow on any other branch. No environment, no secrets.

The release APK is not debuggable, so the Capacitor WebView cannot be inspected over USB. The job
summary (`.github/scripts/apk-cert-report.sh`) prints the APK's certificate SHA-256, whether it is
debuggable, and whether it matches `assetlinks.json`.

## One-time setup

1. In GitHub: Settings, Environments, New environment `android-signing`. Under **Deployment
   branches and tags** choose **Selected branches and tags** and add `master`. Add these
   **environment secrets**: `ANDROID_KEYSTORE_B64` (the base64 of the keystore, one line) and
   `ANDROID_KEYSTORE_PASSWORD`. The alias is not secret and is set in the workflow
   (`parikshapro-release`). Create the environment **before** merging: referencing a missing
   environment makes GitHub create an unrestricted one.
2. Merge, let the Vercel frontend deploy (so `assetlinks.json` is live), then let the Android
   workflow build. Check the job summary says the certificate matches and Debuggable is `no`.
3. **Uninstall the old app once** on every device. Earlier APKs were signed with random debug
   keys, which differ from the release key, so Android refuses to install over them. After this,
   updates install in place. (A release APK also cannot be installed over a debug one, and the
   reverse.)

## Verify on a device

```bash
# 1. The file is live, JSON, no redirect
curl -sI https://parikshapro.vercel.app/.well-known/assetlinks.json   # 200, content-type: application/json

# 2. Google's own check of the statement
curl -s "https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://parikshapro.vercel.app&relation=delegate_permission/common.handle_all_urls"

# 3. What Android decided (look for: verified)
adb shell pm get-app-links in.parikshapro.app
# Android 12+: force a re-check after assetlinks.json changes
adb shell pm verify-app-links --re-verify in.parikshapro.app

# 4. Open a link as an email client would
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://parikshapro.vercel.app/dashboard"
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://parikshapro.vercel.app/privacy"   # must open the browser
```

Then tap the real links in a test email on the phone, with the app closed and with it open.

## Behaviour to know

- **Signed out:** the link opens the app, `ProtectedRoute` sends the student to `/login` (or
  `/intro` on a fresh install), and after login they land on `/dashboard`. The target is not
  remembered yet.
- **Mid-exam:** a link is ignored while `/exam` is open, as a notification tap is.
- **Billing/invoices:** Razorpay invoice URLs are other hosts and stay in the browser.
- **`/results` in an email:** opens My Tests in the app. On the web the same URL has no route and
  falls through to the dashboard; the email should link to `/my-tests` or `/results/<id>`.

## Adding a custom domain (e.g. parikshapro.in)

Only after the domain is live on Vercel. Add the host in three places and keep them in step:
the manifest `<data android:host>`, `APP_LINK_HOSTS` in `src/lib/deepLink.js` (the test checks it
against the manifest), and make sure `https://<host>/.well-known/assetlinks.json` serves the same
file. Each host is verified separately; a host that fails only loses app opening for that host.

## Play App Signing (when we publish)

When the app goes to the Play Store, Google re-signs it with an **app signing key** whose
fingerprint is different from ours. At that point copy it from Play Console, Setup, App signing,
"App signing key certificate" SHA-256, and **add** it to `sha256_cert_fingerprints` in
`assetlinks.json` next to the release key's (the array can hold several), so both Play installs
and our own CI APKs verify. Until then do not add anything: the file lists only the key we
actually sign with.
