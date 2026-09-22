# CLAUDE.md — Master Index

AI-Based Dynamic Accident & Landslide Risk Prediction, Maharashtra. MERN app
+ a live FastAPI model service. Built in one sitting for a college PBL
project — do not add anything beyond what's scoped below.

**Full product scope + the 18-location table → `PRD.md`**
**Full technical spec (architecture, data, APIs, formulas) → `TRD.md`**

Read both before proposing anything not already decided in them. If a
choice isn't covered by either file, stop and ask rather than assuming.

## Non-negotiables (do not silently override these)

- **Two services, not one:** Express/Node owns routes + MongoDB; a separate
  FastAPI service loads the trained model and exposes `POST /predict`. The
  model is served live — never bake its weights into JavaScript.
- **Traffic is not a trained feature.** The accident dataset has no live
  congestion column. TomTom's data is a separate rule-based part of the
  composite score *after* `/predict` runs (`TRD.md` §4), never sent into the model.
- **Landslide risk is entirely rule-based** — rainfall × static slope
  factor (`TRD.md` §5). Not part of the trained model, no dataset for it.
- **Locations: the fixed 18 in `PRD.md` §4 + tap-anywhere probes.** Any
  point in Maharashtra can be scored on demand by tapping the map (not
  stored). Still no free-text geocoding or location search.
- **No auth, no admin panel, no notifications, no user accounts.**
- **Map: Leaflet + Stadia Alidade Smooth tiles (OSM data)** (+ Leaflet.heat
  for landslide mode; the statewide accident surface is an IDW canvas overlay
  clipped to the border — `TRD.md` §7). No Mapbox/Google Maps. Stadia is
  key-free on localhost only.
- **Live refresh is toggle-gated** (`TRD.md` §8) — not always-on polling.
- **Accident score is a weighted composite** (`TRD.md` §4): weather 30 ·
  road 20 · traffic 15 · district history 15 · model 20. History is real
  official data (`TRD.md` §4b). The dataset has ~no signal (CV accuracy ≈
  chance, model output 39–58), so the model is a disclosed baseline, never
  stretched. Every score ships with its ranked reasons; the UI shows only
  weather/road/traffic reasons (the ML baseline is documented, not displayed).

## Open items

- [x] Exact column names in the India accident dataset (`TRD.md` §2).
- [x] Real Open-Meteo + TomTom + `/predict` JSON examples (`TRD.md` §6).
- [x] Final model feature list/order (`TRD.md` §3, `ml-service/model_meta.json`).
- [x] Pin-verify the 18 locations' coordinates (`PRD.md` §4) — done via OSM
      Nominatim + TomTom road snapping; 17 of 18 moved ≥300 m (max ~9 km).

## Running

`npm run setup` once, then `npm run dev` (Docker Desktop must be running for
Mongo). Web :5173 · API :5000 · model :8000. Retrain: `npm run train`.

## Folder structure

See `TRD.md` §10 for the full tree.
