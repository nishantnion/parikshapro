# Android icons (RankDesk)

Every brand image of the Android app (launcher, splash, notification icon) is generated from
the R path in `frontend/public/favicon.svg` by `frontend/scripts/make-android-icons.mjs`.
The outputs are committed, so CI and `cap sync` never need the script.

Regenerate after a brand change:

```bash
cd frontend
node scripts/make-android-icons.mjs   # uses sharp, which ships with @capacitor/assets
```

| Output (under `frontend/android/app/src/main/res`) | What |
|---|---|
| `values/ic_launcher_background.xml` | adaptive icon background, solid `#2563EB` |
| `drawable/ic_launcher_foreground.xml` | white R, inside the central 72dp of the 108dp canvas |
| `drawable/ic_launcher_monochrome.xml` | themed-icon layer (Android 13+) |
| `mipmap-*/ic_launcher.png`, `ic_launcher_round.png` | legacy icons (pre Android 8), 48 to 192px |
| `drawable/ic_splash_logo.xml` | tile + R shown by `drawable/splash.xml` on `#0B1220` |
| `drawable/ic_stat_rankdesk.xml` | status-bar push icon, wired in `AndroidManifest.xml` with colour `notificationAccent` |

`frontend/assets/*.svg` are the matching source images. @capacitor/assets `PushNotifications`
has no Android `smallIcon` option, so the manifest meta-data is the only wiring needed.
