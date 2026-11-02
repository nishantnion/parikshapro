# "Continue with Google" in the Android app

How it works, in short: the app asks Android for a Google ID token for the **web** client id (the same
`VITE_GOOGLE_CLIENT_ID` the website and the backend use) and posts it to `POST /api/auth/google`. The backend is
the same as for the website and did not change.

Google only hands a token to an app it recognises. It recognises the app by **package name** (`in.parikshapro.app`)
plus the **SHA-1 of the key that signed the APK**. GitHub used to sign every APK with a new random debug key, so the
SHA-1 changed on every build and Google refused ("developer error 10"). The fix is one fixed key, kept in GitHub
secrets. You do this setup once.

The repository must stay **private** for this: the key is handed to you as a workflow artifact, and the keygen
workflow refuses to run in a public repository.

## One-time setup

### 1. Make the signing key

1. **Merge this pull request first.** A workflow that is started by hand (`workflow_dispatch`) only shows up in the
   Actions tab once it is on `master`. Expect the **Android APK** run that the merge starts to fail with "The signing
   secrets ... are not set": that is on purpose, a `master` build must be signed with the repository key. It goes
   green in step 6.
2. GitHub, **Actions** tab, workflow **Android signing key (run once)**, **Run workflow**.
3. When it is green, open the run. The log shows two lines, `SHA1:` and `SHA256:`. Copy the **SHA1** line. It is
   public, not a secret. You need it in step 4.
4. At the bottom of the run page, under **Artifacts**, download **rankdesk-signing-key** (the browser saves a zip,
   normally `Downloads\rankdesk-signing-key.zip`). Then **delete the artifact on the run page right away** (the
   bin icon next to it), so the key does not sit on GitHub for the rest of the day.
5. In PowerShell, unzip it into its own folder and go there:

   ```powershell
   Expand-Archive "$env:USERPROFILE\Downloads\rankdesk-signing-key.zip" "$env:USERPROFILE\Downloads\rankdesk-key"
   cd "$env:USERPROFILE\Downloads\rankdesk-key"
   ```

   You now have `rankdesk.jks` (the key) and `password.txt` (its password). If the browser named the zip differently,
   for example `rankdesk-signing-key (1).zip`, use that name.

### 2. Put the key into two repository secrets

In that same PowerShell window:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\rankdesk.jks))) | Set-Clipboard
```

GitHub repo, **Settings, Secrets and variables, Actions, New repository secret**:

1. Name `ANDROID_KEYSTORE_BASE64`, value: paste (Ctrl+V). Save.
2. Back in PowerShell: `Get-Content .\password.txt -Raw | Set-Clipboard`
3. Name `ANDROID_KEYSTORE_PASSWORD`, value: paste. Save.

### 3. Delete everything you downloaded

```powershell
cd ..
Remove-Item -Recurse -Force .\rankdesk-key, .\rankdesk-signing-key.zip
Set-Clipboard -Value $null
```

Windows keeps a clipboard history, and the key and the password are in it now. Press **Win+V** and click **Clear all**.
Also empty the Recycle Bin. From now on the key exists only inside the two GitHub secrets, and GitHub never shows a
secret again. Nobody has to keep a copy: if the secrets are lost, see "If the secrets are lost" below.

### 4. Tell Google about the app

[Google Cloud Console](https://console.cloud.google.com/apis/credentials), the **same project** that has the web
client (`812890342640-...`):

1. **Create credentials, OAuth client ID**.
2. Application type **Android**. Name: `RankDesk Android`.
3. Package name: `in.parikshapro.app`
4. SHA-1 certificate fingerprint: the SHA1 line from step 1. Create.
5. In the menu **Google Auth Platform**, check two pages:
   - **Audience**: user type **External**. If the publishing status is **Testing**, add every Google account you will
     test with under **Test users**. Accounts that are not listed cannot sign in.
   - **Branding**: the app name and support email, which Google shows on the consent screen.

Google can take a few minutes, sometimes a few hours, to pick up a new client.

### 5. Turn the button on in the APK

GitHub repo, **Settings, Secrets and variables, Actions, Variables, New repository variable**:

- Name `VITE_GOOGLE_CLIENT_ID`
- Value: the **web** client id, the same one as on Vercel and the backend's `GOOGLE_CLIENT_ID`
  (`812890342640-dteki4v3hnv3aqkuvnu2q36g29aul14o.apps.googleusercontent.com`). It is public.

Not the Android client id. If the variable is empty, the app shows no Google button.

### 6. Build and test

1. **Actions**, workflow **Android APK**, **Run workflow** (or merge a frontend change).
2. Open the run, then its **Summary**. It must say **APK signing key: repository key** and show a SHA-1. That SHA-1
   must be the one you gave Google in step 4. (The job log, step "Print the signing SHA-1 of the APK", also has the
   line `Signed with: repository key`.)
3. Download the APK from **Artifacts**. If the phone has an older RankDesk APK, **uninstall it first**: it was signed
   with a different key, and Android will not update across keys.
4. Install, open, **Sign in, Continue with Google**. Pick an account. You should land on the dashboard.
   On **Register**, the exam choices and the referral code you typed are used for a new account.

Google's account chooser only works on a real phone (or an emulator image with Google Play), never in a browser.

## If it does not work

| What the app says | Likely cause |
|---|---|
| "Google sign-in is not set up for this version of the app" | Google does not know this APK. The package name or the SHA-1 in the Android client is wrong, or it is not saved yet. Compare the SHA-1 in the Android APK run summary with the client. Wait, then retry. |
| "No Google account found on this phone" | Add a Google account in the phone's Settings. |
| "Google Play services is missing or out of date" | Update Google Play services in the Play Store. |
| "Google would not sign this account in. If the app is still in testing, the account has to be added as a test user" (Google's own text is `[16] Account reauth failed`) | The consent screen is in **Testing** and this account is not under **Google Auth Platform, Audience, Test users**. Or the account turned off "Sign in with Google" for the app in its Google settings. |
| No Google button at all | `VITE_GOOGLE_CLIENT_ID` is not set as a repository variable, or the APK was built before you set it. Run **Android APK** again. |
| The **Android APK** run fails at "Use the repository signing key" | One of the secrets is missing, or only one of the two is set, or the variable `VITE_GOOGLE_CLIENT_ID` is set while the secrets are not. The red message says which. |

For a tester's phone, `adb logcat` filtered on `GoogleProvider` prints the package name and the SHA-1 the phone
sees, which settles any doubt.

## Later: the Play Store

When the app goes to the Play Store with **Play App Signing** (the default), Google Play signs the app you download
from the Store with its **own** key, not ours. That key has its own SHA-1:

1. Play Console, the app, **Test and release, App integrity, App signing**, copy the **SHA-1** of the "App signing
   key certificate".
2. Create a **second** Android OAuth client in Google Cloud: same package name, that SHA-1.

Keep the first one. The APKs from GitHub are still signed with our key and keep working. The current workflow builds
only the debug APK for sharing, not a Play release.

## If the secrets are lost

Secrets cannot be read back, and the key is not stored anywhere else. If they are deleted, or the repository is
recreated:

1. Run **Android signing key (run once)** again. It makes a **new** key with a **new** SHA-1.
2. Redo the download and unzip in step 1 (items 4 and 5), then steps 2 and 3 (secrets, delete files).
3. Add the new SHA-1 as another Android OAuth client (step 4). The old one can be deleted.
4. Everyone who installed an APK signed by the old key has to **uninstall it first** and install the new one.
   Android will not update an app across a different signing key.

## Logging

The shared APK is a debug build. `frontend/capacitor.config.json` sets `loggingBehavior: "none"` and
`android.webContentsDebuggingEnabled: false`, so Capacitor does not print plugin answers (they contain the Google
ID token and the email) to the console or `adb logcat`, and the WebView cannot be inspected from Chrome. The app code
never logs the token. The plugin's own native log lines are outside our control. If you need to debug the WebView
on your own phone, switch both settings back for that build only and do not share that APK.

## Where things are

- Button and flow: `frontend/src/components/GoogleButton.jsx`, `frontend/src/lib/nativeGoogle.js`,
  `frontend/src/lib/googleSignIn.js` (error messages).
- Plugin: `@capgo/capacitor-social-login`, only the Google provider (`frontend/capacitor.config.json`).
- Signing: `frontend/android/app/build.gradle` (reads `RANKDESK_KEYSTORE` and `RANKDESK_KEYSTORE_PASSWORD` from the
  environment), `.github/workflows/android.yml`, `.github/workflows/android-keygen.yml`.
