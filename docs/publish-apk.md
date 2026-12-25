# Publishing a new Android APK to the website

The site serves the APK from `frontend/public/downloads/rankdesk.apk` on `/download`. The binary is committed deliberately, in its own small PR. (rankdeskai.in shows the maintenance page until `VITE_MAINTENANCE` is removed, so `/download` is only visible after that.)

**Rule: publish only a file built by CI from a `master` run, signed with the repository key. Never a local build, and never a try-out build from another branch.** Put the Actions run URL in the PR description so a reviewer can check the SHA-256 against the run.

1. Run the **Android APK** workflow on `master` (or take the run a frontend push started). The build is a signed release APK (not debuggable); the job fails if it is debuggable or if an `.apk` is nested inside it.
2. Download the `rankdesk-apk` artifact and unzip it. Artifacts expire after 30 days, so do this soon after the run.
3. Rename `rankdesk-<sha>.apk` to `rankdesk.apk` and copy it to `frontend/public/downloads/rankdesk.apk` (always that name).
4. Get the hash and size. PowerShell: `(Get-FileHash .\rankdesk.apk -Algorithm SHA256).Hash.ToLower()` and `[math]::Round((Get-Item .\rankdesk.apk).Length / 1MB, 1)`.
5. Edit `frontend/src/legal/apk.js`: `available: true`, `version` (the 7-character commit in the file name inside the artifact), `sizeMb`, `builtOn` (ISO date of the run), `sha256`.
6. Open a PR against `master`. CI runs a unit test that fails when `available: true` but the file is missing or its SHA-256 or size differ from `apk.js`. Merge once green. Vercel deploys it.
7. Open `/download` on the live site, download the file and compare with `Get-FileHash`.

Every committed APK stays in git history for good, so each release adds a few MB to the repository. A GitHub Release asset is an option instead (the page would link to the release URL; not implemented).

Founder action: protect `master` (require a PR and green CI) so nobody can push an APK straight to it. On a private repository this may need a paid GitHub plan.

The `/download` page shows "Coming soon" until `apkReady()` is true. Headers for `/downloads/*.apk` are in `frontend/vercel.json`. `/download` is not registered in the native app, and the workflow removes `dist/downloads` before `cap sync`, so the APK is never packaged into the app or the Play bundle.
