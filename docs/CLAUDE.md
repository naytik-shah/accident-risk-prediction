# CLAUDE.md — Master Index

AI-Based Dynamic Accident & Landslide Risk Prediction for the **Mumbai
Metropolitan Region (MMR)**. MERN app + a live FastAPI model service.
College PBL project — do not add anything beyond what's scoped below.

> **v2 (built 2026-10-21): MMR is the project.** After the faculty review,
> the app opens on MMR with a model trained on real MMR crash locations and
> a "why crashes happen" panel. The v1 statewide app stays as a toggle,
> **frozen**: its only addition is a major-highways layer. Do not spend time
> improving it. Status and known gaps: `PRD.md` §10.

> **v3 (built 2026-12-11): accounts and live updates.** Logged-in users send
> live road reports, confirm or dismiss them, and share trips (crowd speed);
> every open map gets these within seconds. Viewing needs no account. Scope
> `PRD.md` §3c / §10b; spec `TRD.md` Part C §21–§27.

**Product scope, MMR data and areas, why-panel, status → `PRD.md`**
(v2: §1–§3, §5–§11; v3: §3c, §10b; v1 statewide: §3b, §4)
**Technical spec → `TRD.md`** (v2 MMR: Part B §12–§20; v3 live layer: Part C
§21–§27; v1 statewide: §1–§9; highways: §4d)

Read both before proposing anything not already decided in them. If a
choice isn't covered by either file, stop and ask rather than assuming.
Keep the existing section numbers: code comments cite them.

## Non-negotiables (do not silently override these)

- **Two services, not one:** Express/Node owns routes + MongoDB; a separate
  FastAPI service loads the trained models and serves `POST /predict` (v1
  statewide) and `POST /predict/mmr` (v2). Models are served live — never
  bake weights into JavaScript.
- **MMR is the project; the statewide view is frozen v1** (+ highways,
  `TRD.md` §4d). Pune / rest of Raigad only later, through region config.
- **The MMR model is trained on real data and validated honestly**
  (`TRD.md` §13). Its labels are official, exactly located black spots
  (2021–23); its features come from OSM. Use spatial CV only (never random
  splits) and report out-of-fold metrics as they come out. Every training
  round is logged in `mmr_model_meta.json`; a round replaces the served model
  only if its held-out PR-AUC is higher. The Mumbai Traffic Police junctions
  that are not near a black spot are an **independent hold-out**: never train
  on them.
- **No label leakage:** black spots are the MMR model's labels, so they are
  never also a part of the MMR score (cards only).
- **No invented numbers:** every why-panel figure cites its source (report,
  page). Missing data is shown as missing. Wards are never shaded by deaths
  (no public per-ward counts). Case studies keep the reports' own hedges
  ("preliminary", "police said").
- **Traffic is not a trained feature** in either model. TomTom is a separate
  rule-based part of the composite, never sent into a model. In MMR (v3.1) TomTom
  Traffic Flow tiles are fetched every 15 min for the whole map (`TRD.md` §19) and
  the exact Flow Segment call runs on tap or card open. A request counter keeps both
  inside TomTom's free monthly tier. Missing traffic is `null`, never 0.
- **Landslide risk is entirely rule-based** — rainfall × slope factor
  (`TRD.md` §5). No dataset, no model.
- **Points:** MMR = official black spots + tap-anywhere in MMR. Statewide =
  the fixed 18 in `PRD.md` §4 + tap-anywhere. No free-text geocoding or
  location search.
- **Accounts only for the live layer (v3).** Email + password, needed only to
  report, vote or share a trip; viewing stays open. Admins are emails in
  `ADMIN_EMAILS`. Still no admin panel, no notifications, no social login.
- **User data is rule-based and labelled (v3).** Live reports are their own
  score part ("Live user reports (unverified)", 15%) that exists only where
  reports are near (`TRD.md` §23); crowd trip speed stands in for traffic only
  where TomTom has none (§24). Neither is ever a model input or label. With no
  reports or trips, scores must equal the v2 scores (unit-tested). Simulated
  trips are labelled simulated everywhere.
- **Map: Leaflet + Stadia Alidade Smooth tiles (OSM data).** No Mapbox/Google
  Maps. Stadia is key-free on localhost only.
- **Live refresh is toggle-gated** (`TRD.md` §8) — not always-on polling.
  v3's push stream (§25) only carries small events when something changes.
- **Scores are weighted composites with ranked reasons:**
  - MMR (`TRD.md` §14.0, v3.2): road colour = hotspot probability ÷ base rate; live
    arrow = time × weather × traffic × reports (relative risks, `SEVERITY=all`).
    `CALIBRATION=legacy` keeps the old composite (§14.1): model 40 · weather 25 · traffic 15 · time-of-day /
    season 20 (from real crash distributions). A missing weather or traffic
    part is dropped and its weight shared; the UI says so.
  - Statewide (`TRD.md` §4, v3.1): weather 37.5 · road 25 · traffic 18.75 ·
    district history 18.75 · model 0. That model is the v1 Kaggle baseline
    (CV ≈ chance): shown as "not used in the score", never stretched.
- **Server reads the served model's feature list** (`/mmr/meta`) and sends
  exactly those columns of `cells.json`, so the data can grow without breaking
  whichever model is deployed.

## Open items

v1 (done): column names, API examples, model interface, pin-verified
locations.

v2 (MMR) — done: black-spot parse and hand-check, Mumbai Traffic Police
tables, MMR border and 46 areas, OSM road cells and features, model rounds,
scoring, UI, why-panel, highways. See `PRD.md` §10 for the known gaps.

Ideas not done: the 2024 Mumbai report; Thane / Navi Mumbai time-of-day data;
a MoRTH / NCRB cause breakdown; Pune; per-cell SHAP reasons.

## Running

`npm run setup` once, then `npm run dev` (Docker Desktop must be running for
Mongo). Web :5173 · API :5000 · model :8000. Retrain v1: `npm run train`.
Retrain MMR: `npm run train:mmr`. v3: `npm --prefix server run seed:demo`
(demo admin + user, passwords into `server/.env`), `npm --prefix server test`
(unit tests), `npm run share` (https phone link via Cloudflare, `TRD.md` §27).
On this Mac the API runs on :5001 (macOS AirPlay holds :5000).
Rebuild MMR data: `npm run data:mmr` (needs `ml-service/requirements-build.txt` and the raw downloads, see
`README.md`).

## Folder structure

See `TRD.md` §10 for the full tree (v2 additions listed there).
