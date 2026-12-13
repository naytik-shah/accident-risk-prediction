# Deploying MargSuraksha

Status: **plan agreed, nothing built or deployed yet** (13 Dec 2026).

This file holds the plan, what it rests on, and a checklist of the steps only
you can do. The build steps run in a later session, and that session stops and
waits for you at every box in the checklist.

---

## 1. What we decided

| Question | Decision |
|---|---|
| Where it runs | Express + the built React app on **Render** (free). Database on **MongoDB Atlas M0** (free). |
| FastAPI | Also on Render (free), and still the model that scores the map. Express wakes it on start and pings it every 10 min, as it does now, so it's awake whenever Express is. |
| Saved scores (backup) | At training time the served MMR model's scores are also saved to a JSON file. Express uses it only while FastAPI is still waking up (the first minute after a cold start), so the map is never blank. The UI says when it's showing saved scores. |
| Keeping it awake | An UptimeRobot ping, switched on **only on demo days**. |
| App name | **MargSuraksha**: the name is changed everywhere it matters (page title, app manifest, Render service names, README). |
| Phone app | A PWA, wrapped as an Android APK with Bubblewrap. |

## 2. What we checked (13 Dec 2026, each provider's own page)

| Provider | Free limit today | What it means for us |
|---|---|---|
| Render | 750 free hours a month **per account**; sleeps after 15 min with no visitors; wakes in about 1 min; 512 MB memory, 0.1 CPU; files on disk are wiped on restart | One service can stay awake all month (a month is at most 744 hours). Two can't. |
| Hugging Face Spaces | Docker Spaces now need a paid PRO plan | Free FastAPI on Hugging Face is no longer possible. |
| MongoDB Atlas M0 | 512 MB storage, free forever, no backups | Enough for reports, trips and accounts. |
| AWS EC2 | No longer 12 months free: $100 credit (up to $200), a card, and the account closes after 6 months | Always awake, but needs a card and server setup, and it ends. Not chosen. |
| Koyeb / Fly.io | No free always-on service (Fly gives $5 a month of usage once you add a card) | Not chosen. |
| UptimeRobot | 50 monitors, a check every 5 min, free | Enough to stop Render going to sleep. |

**Why not leave both services awake on Render?** 2 services × 744 hours =
1,488 hours, about twice the 750 free hours. Render would suspend both
services partway through the month.

**Why not leave both services awake all month?** See above. On demo days both
are awake together, which uses about 2 hours of free time per hour of demo.
That leaves room for roughly 375 awake hours a month, far more than demo days
need.

**Why the saved JSON is exact, not a guess:** the MMR model's 50 inputs are all
fixed road features (road length, junctions, signals, bus stops, …). None of
them change minute to minute, so the model gives the same score for a cell
every time. Live weather and time of day are added on top in Express, as they
are now. The statewide (v1) model does take weather as an input. It has only a
few input combinations, so the build session will either save every
combination too, or keep that view on FastAPI and show the existing "model
asleep" fallback.

## 3. How it will work

```
Phone / browser ──https──▶ margsuraksha.onrender.com  (Express + React, Render)
                                │  backup: mmr_predictions.json, only while FastAPI wakes
                                │  every 15 min: TomTom tiles + weather → new map
                                │  /api/live/stream  (live events, or polling)
                                ├──▶ MongoDB Atlas M0  (reports, trips, accounts)
                                └──▶ margsuraksha-ml.onrender.com  (FastAPI, scores the map;
                                      woken by Express on start + every 10 min)
UptimeRobot ──every 5 min, demo days only──▶ /api/health
```

- **15-minute TomTom refresh.** It runs inside Express, so it runs whenever
  Express is awake. On demo days the ping keeps it awake all day. On other days
  it pauses while the server sleeps and starts again on the next visit.
- **Live events (Server-Sent Events).** Render passes streaming responses
  through. The build session will add a small "still here" message every
  ~25 seconds so no proxy closes the connection, and check it on the deployed
  URL. If it ever fails, the app already switches to polling
  `/api/live/events` by itself (`client/src/hooks/useLive.js`).
- **Location on the phone.** Browsers only share location on `https://`.
  Render gives every service https, so nothing extra is needed.

## 4. Build steps (for the next session)

1. **Rename to MargSuraksha** in the page title, manifest, `render.yaml`
   service names, README and the in-app header. Leave folder names and the
   database name alone so nothing breaks.
2. **Saved predictions.** Add a step to `notebooks/train_mmr_model.py` that
   writes `server/data/mmr/mmr_predictions.json` (cell id → hotspot chance,
   risk score, plus the model round it came from). It's rewritten only when a
   new round replaces the served model. Express uses it only until FastAPI
   answers, and only if the round matches FastAPI's `/mmr/meta`.
3. **Render setup.** Update `render.yaml`: both services, new names. Keep the
   existing wake-up loop in `server/services/model.js`.
4. **Live events.** Add the heartbeat and the headers that stop buffering, and
   test on the live URL.
5. **PWA.**
   - `client/public/manifest.webmanifest`: name and short name "MargSuraksha",
     icons 192 px and 512 px (plus a "maskable" one), theme colour from the
     app, `display: "standalone"`, `start_url: "/"`.
   - A service worker that caches only the built static files (JS, CSS,
     icons, fonts). Anything under `/api` always goes to the network and is
     never cached.
   - Check that the install prompt appears in Chrome on the live URL.
6. **Android APK (Bubblewrap / Trusted Web Activity).**
   - `bubblewrap init --manifest https://margsuraksha.onrender.com/manifest.webmanifest`
   - Create the signing key (see "Keystore" below).
   - Express serves `/.well-known/assetlinks.json` with the key's SHA-256
     fingerprint, so Android opens the app full-screen with no browser bar.
   - `bubblewrap build` → `app-release-signed.apk`.
7. **Uptime ping** on UptimeRobot, paused by default.
8. **Final check** on a real phone: install, open, location, live events, a
   report.

## 5. Your checklist (the build session waits at each box)

Don't paste keys or passwords into the chat. Wherever a secret goes, I'll open
the exact page and tell you which box to fill; you paste it there yourself.
This keeps secrets out of the chat history and out of git.

- [ ] **Sign in** to GitHub, Render and MongoDB Atlas in the browser pane when asked.
- [ ] **Push** the branch / approve the merge so Render can deploy from GitHub.
- [ ] **Atlas:** check there's a database user (or reset its password), and that
      Network Access allows `0.0.0.0/0`. Copy the connection string.
- [ ] **Render → New → Blueprint:** paste `MONGO_URI`, `TOMTOM_API_KEY` and
      `ADMIN_EMAILS` into Render's own boxes.
- [ ] **Render:** after the first deploy, paste the FastAPI service's URL into
      `ML_SERVICE_URL` and press redeploy.
- [ ] **Stadia Maps dashboard:** add `margsuraksha.onrender.com` to allowed
      domains (or the map tiles won't load).
- [ ] **Approve downloads** Bubblewrap needs: the `@bubblewrap/cli` npm package,
      a Java JDK and the Android SDK tools (about 1 GB in all; I'll name each
      one before downloading it).
- [ ] **Keystore password:** type it yourself when Bubblewrap asks. Write it in
      a password manager. If you lose it, you can't update the app.
- [ ] **UptimeRobot:** sign up (free) and confirm the email. I'll set up the
      monitor after that.
- [ ] **Phone:** allow "Install unknown apps" for your file manager or browser,
      then install the APK (steps below).

## 6. Keystore and secrets

- The signing key will be at **`~/keys/margsuraksha/android.keystore`**, outside
  this project folder, so it can never be committed. Keep a copy on a pen
  drive or in cloud storage you trust. The same key must sign every future
  version of the app.
- The build session adds `*.keystore`, `*.jks` and `twa-manifest.json` with
  any stored passwords to `.gitignore` before Bubblewrap runs.
- Secrets live only in Render's environment settings and your local `.env`
  (already ignored by git). The SHA-256 fingerprint in `assetlinks.json` is
  public and safe to commit.

## 7. Installing the APK on an Android phone

1. Send `app-release-signed.apk` to your phone (USB cable, Google Drive or
   WhatsApp "Document").
2. Tap it. Android asks to allow installs from that app (Files, Drive or
   Chrome): tap **Settings → Allow from this source**, then go back.
3. Tap **Install**. If Play Protect warns that the app is unknown, tap
   **More details → Install anyway** (it's unknown because it isn't on the
   Play Store, not because something is wrong with it).
4. Open MargSuraksha and allow location when asked.

## 8. Before showing your guide (demo days)

- **About 30 minutes before:** resume the UptimeRobot monitor, then open the
  site once yourself. The first visit may take about a minute while Render
  wakes it up. That's the free-tier cold start; it isn't a bug.
- To show the ML service is live, open
  `https://margsuraksha-ml.onrender.com/health` (or the app's Why panel).
- **Afterwards:** pause the monitor to save free hours.
- If the app was asleep, the map shows the last saved data at first. The next
  15-minute refresh brings it up to date, or press refresh (once a minute at
  most).

## 9. Known limits

- **Project rule (`docs/CLAUDE.md`):** models are served live by FastAPI. This
  plan keeps that: FastAPI scores the map whenever it's awake. The saved JSON
  covers only the first minute after a cold start, and the UI labels it.
  **Your call:** confirm this backup is fine with your guide, or drop it and
  show "model waking up" for that minute instead.

- **Cold start:** about 1 minute after 15 idle minutes, on both services.
- Render may restart a free service at any time. Saved reports are in Atlas,
  so they survive; anything only in memory is rebuilt on start.
- Only 750 free hours a month on Render. Demo-day pinging keeps us well below
  that.
- No Atlas backups on the free tier.
