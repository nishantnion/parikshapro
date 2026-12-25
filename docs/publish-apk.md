# Publishing a new Android APK to the website

The site serves the APK from `frontend/public/downloads/rankdesk.apk` on `/download`. The binary is committed deliberately, in its own small PR.

1. Run the **Android APK** workflow (`.github/workflows/android.yml`) on `master` and download the `rankdesk-apk` artifact from the run. Unzip it.
2. Copy the file to `frontend/public/downloads/rankdesk.apk` (always that name).
3. Get the size and hash. PowerShell: `(Get-Item .\rankdesk.apk).Length / 1MB` and `Get-FileHash .\rankdesk.apk -Algorithm SHA256`. Use the lowercase hash.
4. Edit `frontend/src/legal/apk.js`: `available: true`, `version` (the 7-character commit in the artifact name), `sizeMb` (one decimal), `builtOn` (ISO date), `sha256`.
5. Open a PR against `master`, let CI pass, merge. Vercel deploys it.
6. Open `/download` on the live site, download the file and compare the SHA-256 shown with `Get-FileHash`.

The `/download` page shows "Coming soon" until `apkReady()` is true (all fields filled and `available: true`). Headers for `/downloads/*.apk` are in `frontend/vercel.json`.
