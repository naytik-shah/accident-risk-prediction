# CLAUDE.md — Master Index

AI-Based Dynamic Accident & Landslide Risk Prediction for the **Mumbai
Metropolitan Region (MMR)**. MERN app + a live FastAPI model service.
College PBL project — do not add anything beyond what's scoped below.

> **v2 (built 2026-10-21): MMR is the project.** After the faculty review,
> the app opens on MMR with a model trained on real MMR crash locations and
> a "why crashes happen" panel. The v1 statewide app stays as a toggle,
> **frozen**: its only addition is a major-highways layer. Do not spend time
> improving it. Status and known gaps: `PRD.md` §10.

**Product scope, MMR data and areas, why-panel, status → `PRD.md`**
(v2: §1–§3, §5–§11; v1 statewide: §3b, §4)
**Technical spec → `TRD.md`** (v2 MMR: Part B §12–§20; v1 statewide: §1–§9;
highways: §4d)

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
  rule-based part of the composite, never sent into a model. In MMR it is
  fetched only on tap or card open (free quota).
- **Landslide risk is entirely rule-based** — rainfall × slope factor
  (`TRD.md` §5). No dataset, no model.
- **Points:** MMR = official black spots + tap-anywhere in MMR. Statewide =
  the fixed 18 in `PRD.md` §4 + tap-anywhere. No free-text geocoding or
  location search.
- **No auth, no admin panel, no notifications, no user accounts.**
- **Map: Leaflet + Stadia Alidade Smooth tiles (OSM data).** No Mapbox/Google
  Maps. Stadia is key-free on localhost only.
- **Live refresh is toggle-gated** (`TRD.md` §8) — not always-on polling.
- **Scores are weighted composites with ranked reasons:**
  - MMR (`TRD.md` §14): model 40 · weather 25 · traffic 15 · time-of-day /
    season 20 (from real crash distributions). A missing weather or traffic
    part is dropped and its weight shared; the UI says so.
  - Statewide (`TRD.md` §4, unchanged): weather 30 · road 20 · traffic 15 ·
    district history 15 · model 20. That model is the v1 Kaggle baseline
    (CV ≈ chance): disclosed, never stretched.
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
Retrain MMR: `npm run train:mmr`. Rebuild MMR data: `npm run data:mmr`
(needs `ml-service/requirements-build.txt` and the raw downloads, see
`README.md`).

## Folder structure

See `TRD.md` §10 for the full tree (v2 additions listed there).
