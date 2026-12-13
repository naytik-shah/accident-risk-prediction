# Deploying MargSuraksha

Status: **deployed and working** (13 Dec 2026). Live site, phone app (APK)
and the model service all checked; the APK was installed and tested on a
real phone.

| What | Where |
|---|---|
| Live site (Express + React) | https://margsuraksha-ocbt.onrender.com |
| Model service (FastAPI) | https://margsuraksha-ml-ocbt.onrender.com/health |
| Database | MongoDB Atlas M0 (free) |
| Android app | `MargSuraksha.apk`, version 2, package `com.onrender.margsuraksha_ocbt.twa` |
| Signing key | `~/keys/margsuraksha/android.keystore`, alias `android` (outside the repo) |
| Deploys from | GitHub `master` (Render Blueprint `margsuraksha`, `render.yaml`) |

Render added `-ocbt` to the service names because `margsuraksha` was
already taken in the account.

---

## 1. How to change the app later

**Any change to the website, server or model: just push to `master`.**
Render rebuilds and redeploys by itself (about 5 to 10 minutes). Check
https://margsuraksha-ocbt.onrender.com/api/health afterwards.

**The APK does not need rebuilding for that.** The Android app is a
full-screen window onto the live site (a Trusted Web Activity), so it shows
whatever the site shows, the next time it is opened.

Rebuild the APK only if one of these changes: the app name, the icon, the
site address, the start page, or the Android permissions (location). Then:

1. Edit `android-apk/twa-manifest.json` (keep `startUrl` as `/`; raise
   `appVersionCode` and `appVersionName` by 1).
2. `cd android-apk && bubblewrap update --skipVersionUpgrade && bubblewrap build`
3. Type the keystore password twice. The APK is `android-apk/app-release-signed.apk`.

`android-apk/` is gitignored (it holds build output and the config).

## 2. What we did (13 Dec 2026)

1. **Branches.** `toolbar-menu` held all the work; `master`, `mmr` and
   `live-reports` were older and identical, so `master` was fast-forwarded to
   it. Render deploys `master`.
2. **PWA.** `client/public/manifest.webmanifest`, icons (192, 512, maskable
   512), and `client/public/sw.js`, a service worker that caches only static
   files (never `/api`). Registered in `client/src/main.jsx` in production
   only. Express serves `sw.js` with `Cache-Control: no-cache`.
3. **Render.** `render.yaml` service names changed to `margsuraksha` and
   `margsuraksha-ml`; created through Render → New → Blueprint on `master`.
   `MONGO_URI`, `TOMTOM_API_KEY` and `ADMIN_EMAILS` were typed into Render's
   own boxes; `ML_SERVICE_URL` is `https://margsuraksha-ml-ocbt.onrender.com`.
4. **MongoDB login.** The first `MONGO_URI` still had the `<db_password>`
   placeholder, so the app never started ("bad auth"). Fixed with a new Atlas
   database user and a letters-and-numbers password, then a manual redeploy
   (an env change does not restart a deploy that is stuck waiting on its
   health check: cancel it, then Manual Deploy → Deploy latest commit).
5. **Stadia Maps.** `margsuraksha-ocbt.onrender.com` added to the allowed
   domains, so the map tiles load.
6. **APK.** `@bubblewrap/cli`, JDK 17 and the Android SDK (in
   `~/.bubblewrap`). `bubblewrap init` from the live manifest, with
   geolocation on, Play Billing off, notifications off. The keystore was made
   with `keytool` (init was cut short by a network error before it could).
   Version 1 opened a broken address because the start URL was saved as a full
   link; version 2 uses `/`.
7. **Android app link.** `client/public/.well-known/assetlinks.json` holds the
   key's SHA-256 fingerprint; Express serves it at
   `/.well-known/assetlinks.json`, so Android opens the app full-screen with
   no browser bar.

Skipped on purpose: the saved-scores backup (the map shows "model waking up"
for the first minute after a cold start) and the UptimeRobot ping.

## 3. Free-tier limits

| Provider | Limit | What it means |
|---|---|---|
| Render | 750 free hours a month for the whole account; sleeps after 15 min idle; wakes in about 1 min | Both services sleep when unused. The first visit after a pause takes about a minute. |
| MongoDB Atlas M0 | 512 MB, no backups | Enough for reports, trips and accounts. |

**Old services:** the Render account also has `margsuraksha`,
`margsuraksha-ml`, `maharashtra-risk` and `maharashtra-risk-ml` from earlier
attempts. Suspend them in the Render dashboard so they don't use free hours.

## 4. Before showing your guide (demo days)

- Open https://margsuraksha-ocbt.onrender.com about 5 minutes before. The
  first visit wakes both services (about a minute).
- To show the model is served live, open
  https://margsuraksha-ml-ocbt.onrender.com/health (or the app's Why panel).

## 5. Installing the APK on an Android phone

1. Send `MargSuraksha.apk` to the phone (Drive, USB, or WhatsApp "Document").
2. Tap it. If Android asks, tap **Settings → Allow from this source**, then go
   back.
3. Tap **Install**. If Play Protect warns, tap **More details → Install
   anyway** (it's unknown only because it isn't on the Play Store).
4. Open MargSuraksha and allow location.

## 6. Keys and secrets

- The signing key `~/keys/margsuraksha/android.keystore` and its password:
  keep a copy somewhere safe (pen drive or trusted cloud storage). The same key
  must sign every future version, or phones won't accept the update.
- `*.keystore`, `*.jks`, `twa-manifest.json` and `android-apk/` are
  gitignored.
- Secrets live only in Render's environment settings and your local `.env`.
  The fingerprint in `assetlinks.json` is public and safe to commit.
