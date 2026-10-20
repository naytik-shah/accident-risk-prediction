# CLAUDE.md — Master Index

AI-Based Dynamic Accident & Landslide Risk Prediction for the **Mumbai
Metropolitan Region (MMR)**. MERN app + a live FastAPI model service.
College PBL project — do not add anything beyond what's scoped below.

> **v2 (2026-10-20): MMR is the project.** After the faculty review, the app
> opens on MMR with a model trained on real MMR crash locations and a "why
> crashes happen" panel. The v1 statewide app stays as a toggle, **frozen**:
> its only addition is a major-highways layer. Do not spend time improving it.
> v2 is planned, not built yet; status is in `PRD.md` §10.

**Product scope, MMR data and areas, why-panel, status → `PRD.md`**
(v2: §1–§3, §5–§11; v1 statewide: §3b, §4)
**Technical spec → `TRD.md`** (v2 MMR: Part B §12–§19; v1 statewide: §1–§9;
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
  (`TRD.md` §13). Its labels are official located black spots (2021–23) +
  Mumbai Traffic Police high-risk junctions; its features come from OSM.
  Use spatial CV only (never random splits) and report out-of-fold metrics
  as they come out.
- **No label leakage:** black spots are the MMR model's labels, so they are
  never also a part of the MMR score (cards only).
- **No invented numbers:** every why-panel figure cites its source (report,
  year). Missing data is shown as missing. Wards are never shaded by deaths
  (no public per-ward counts).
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
    season 20 (from real crash distributions).
  - Statewide (`TRD.md` §4, unchanged): weather 30 · road 20 · traffic 15 ·
    district history 15 · model 20. That model is the v1 Kaggle baseline
    (CV ≈ chance): disclosed, never stretched.

## Open items

v1 (done):
- [x] Exact column names in the India accident dataset (`TRD.md` §2).
- [x] Real Open-Meteo + TomTom + `/predict` JSON examples (`TRD.md` §6).
- [x] Final model feature list/order (`TRD.md` §3, `ml-service/model_meta.json`).
- [x] Pin-verify the 18 locations' coordinates (`PRD.md` §4).

v2 (MMR) — see `PRD.md` §10 for the full list:
- [ ] Parse + hand-check the location-wise black-spot list (`TRD.md` §12).
- [ ] Fetch and transcribe Mumbai Traffic Police / MoRTH / NCRB tables.
- [ ] MMR border, ~35 areas, OSM road cells + features.
- [ ] Train + validate the MMR model; fix the *provisional* constants in `TRD.md`.
- [ ] Final MMR area list and police-unit mapping (`TRD.md` §16).

## Running

`npm run setup` once, then `npm run dev` (Docker Desktop must be running for
Mongo). Web :5173 · API :5000 · model :8000. Retrain v1: `npm run train`
(v2 adds `npm run train:mmr`).

## Folder structure

See `TRD.md` §10 for the full tree (v2 additions listed there).
