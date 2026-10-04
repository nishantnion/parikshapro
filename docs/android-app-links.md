# Android App Links

A link in an email (`https://parikshapro.vercel.app/results`) opens the same screen **inside the
Android app** when it is installed, and the website otherwise. Email clients such as Gmail do not
follow custom schemes, so this uses verified `https` links, not `in.parikshapro.app://`.

## How it works

1. **The manifest claims the links.** `frontend/android/app/src/main/AndroidManifest.xml` has an
   `<intent-filter android:autoVerify="true">` on `MainActivity` for `https://parikshapro.vercel.app`
   and the app's screens: `/`, `/dashboard`, `/results`, `/my-tests`, `/schedule`,
   `/test-instructions`, `/verify-email`, `/notifications`, `/rankings`, `/roadmap`, `/study`,
   `/mentors`, `/forum`.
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
   `frontend/src/lib/deepLink.js` is the allow-list: https only, host in `APP_LINK_HOSTS`, first
   path segment in `APP_LINK_ROUTES`, every segment `[A-Za-z0-9_-]`, no `%`, no `\`, no `//`.
   Anything else is ignored. The result is opened with a full navigation, exactly like a
   push-notification tap, and is skipped while `/exam` is open.
4. **A stable signing key.** Verification only works if every APK is signed with the same key. CI
   used to sign each build with a fresh random debug key. `.github/workflows/android.yml` now
   installs the key from the secret `ANDROID_DEBUG_KEYSTORE_B64` into `~/.android/debug.keystore`
   before `assembleDebug`. With no secret it falls back to the old random key (CI never breaks, but
   links will not verify). The job summary prints the APK's certificate SHA-256 and says whether it
   matches `assetlinks.json`.

Current fingerprint in `assetlinks.json` (debug key, CN=ParikshaPro Debug):

```
1A:CF:03:5B:19:A8:88:C6:91:A0:0B:01:76:BC:F3:0A:2C:75:37:0E:5E:98:D3:03:72:9B:5C:72:45:D6:3B:9D
```

## One-time setup

1. Add the repository secret `ANDROID_DEBUG_KEYSTORE_B64` (the base64 of the debug keystore,
   alias `androiddebugkey`, store and key password `android`). The keystore itself is **never
   committed**; `*.keystore`, `*.jks` and `*.keystore.b64` are git-ignored.
2. Merge, let the Vercel frontend deploy (so `assetlinks.json` is live), then let the Android
   workflow build. Check its job summary says the certificate matches.
3. **Uninstall the old app once.** APKs built before this carry random debug keys, which differ
   from the stable key, so Android refuses to install over them. After this, updates install in
   place.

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
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://parikshapro.vercel.app/results"
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://parikshapro.vercel.app/privacy"   # must open the browser
```

Then tap the real links in a test email on the phone, with the app closed and with it open.

## Behaviour to know

- **Signed out:** the link opens the app, `ProtectedRoute` sends the student to `/login` (or
  `/intro` on a fresh install), and after login they land on `/dashboard`. The target is not
  remembered yet.
- **Mid-exam:** a link is ignored while `/exam` is open, as a notification tap is.
- **Billing/invoices:** Razorpay invoice URLs are other hosts and stay in the browser.

## Adding a custom domain (e.g. parikshapro.in)

Only after the domain is live on Vercel. Add the host in three places and keep them in step:
the manifest `<data android:host>`, `APP_LINK_HOSTS` in `src/lib/deepLink.js` (plus its test),
and make sure `https://<host>/.well-known/assetlinks.json` serves the same file. Each host is
verified separately; a host that fails only loses app opening for that host.

## Play App Signing (when we publish)

When the app goes to the Play Store, Google re-signs it with an **app signing key** whose
fingerprint is different from our debug key. Copy it from Play Console, Setup, App signing, "App
signing key certificate" SHA-256, and add it to `sha256_cert_fingerprints` in `assetlinks.json`
next to the debug one (the array can hold several). Keep the debug fingerprint so CI builds still
verify. If we also ship a locally signed release build, add its certificate too.
