# Maharashtra Accident & Landslide Risk Map

AI-based, **live** accident and landslide risk for Maharashtra. **Tap any
road in the state** and it's scored on the spot from live weather
(Open-Meteo), live traffic (TomTom), the road's shape and slope (OSM +
elevation), the district's official crash record, and a trained ML model.
Eighteen curated hotspots and an 87-cell weather grid keep a live statewide
risk surface, and a Districts view maps official road deaths per person.
Every score comes with a plain-English explanation of *why*.

Built as a college PBL project. Stack: **React (Vite) · Express · MongoDB ·
FastAPI (scikit-learn) · Leaflet + Stadia/OpenStreetMap tiles**.

> **v2 in progress (Oct 2026): focus moves to the Mumbai Metropolitan
> Region.** After the faculty review, the app will open on MMR with:
> - a model trained on the official located black spots (2021–23) and
>   Mumbai Traffic Police high-risk junctions, using OSM road features and
>   spatial cross-validation
> - ~35 areas (BMC wards + MMR city corporations)
> - an in-app "Why crashes happen" analysis of 2019–2024
>
> The statewide app below stays as a toggle and gains a major-highways
> layer. This README describes the current (v1) app; the v2 plan is in
> [`docs/PRD.md`](docs/PRD.md) and [`docs/TRD.md`](docs/TRD.md) (Part B).

---

## Features

- **Tap any road.** Snaps to the nearest road and scores it in ~1–2 s:
  road class, bends, gradient (so any ghat gets a landslide score), live
  traffic and weather, district history.
- **Districts view.** All districts shaded by road deaths per lakh people
  (2022), ranked, with crashes, deaths and black spots — official data.
- **Statewide risk surface.** Live scores from 18 locations and 87 grid cells,
  interpolated (IDW) and clipped to the Maharashtra border.
- **Explainable scores.** Tap a pin and a card opens next to it with a
  plain-language reason ("Dense fog and ghat hairpins") and the top
  contributing factors.
- **Landslide mode.** A rule-based landslide score (24 h rainfall × slope
  factor) for the 6 ghat zones.
- **Details panel.** Every reason, a weather / road / traffic breakdown,
  the landslide rule, live conditions (rain, visibility, traffic, wind,
  temperature, daylight) and a trend of recent refreshes.
- **Heatmap view.** One button hides the panels and pins and shows the full
  statewide surface.
- **Demo-mode live refresh.** A toggle re-fetches everything every 3 minutes.
  When it's off, data loads once on open or when you refresh by hand.
- **Degrades gracefully:**
  - Weather down → that location shows "unavailable" rather than a stale number.
  - Traffic or model down → its weight is shared across the other parts.
- **Minimal map-first UI.** Stadia "Alidade Smooth" tiles that follow system
  light/dark, clustered score pins, a collapsible list, and a draggable
  bottom sheet on mobile.
- **Deep links:** `/#malshej-ghat` (card open), `/#malshej-ghat/details`
  (details open), `/?view=heat` (heatmap view), `/?probe=19.335,73.776`
  (score a point), `/?view=districts&district=Nashik`.

---

## Architecture

```
React (Vite, :5173)
   │  /api  (Vite dev proxy)
   ▼
Express (:5000) ──► Open-Meteo   (1 batched call for 18 points, 1 for the grid)
   │           ──► TomTom Flow  (1 call per location)
   │           ──► FastAPI (:8000)  POST /predict, /predict/batch
   ▼
MongoDB (:27017, Docker)  ← Location + RiskSnapshot collections
```

- **FastAPI** loads `risk_model.pkl` once and is stateless: features go in, a
  score comes out.
- **Express** owns every route and the database, fetches live data, builds the
  feature vectors, applies the scoring rules and stores a snapshot per refresh.
- **Traffic, weather hazard, road hazard and landslide are rule-based.** None
  of them is a trained feature.

---

## How the scores work

### Accident risk (0–100)

```
accident_risk = 0.30 × weather + 0.20 × road + 0.15 × traffic + 0.15 × history + 0.20 × model
```

| Part | Source | What raises it |
|---|---|---|
| Weather | Open-Meteo (live) | rain intensity, wet road, low visibility, night / twilight, thunderstorm, strong gusts |
| Road & location | static per location | ghat hairpins, junction, bridge, speed limit, road type, pedestrian crossing, steep slope |
| Traffic | TomTom (live) | slowdown vs free-flow speed, road closures |
| District history | official 2022 data | road deaths per lakh people, black spots 2021–23 |
| ML model | FastAPI `/predict` | `P(Serious)×50 + P(Fatal)×100` |

Bands: **Low** <30 · **Moderate** 30–50 · **High** 50–70 · **Severe** ≥70.

### Landslide risk (6 ghat zones)

```
landslide = min(100, rainfall_24h_mm / 100 × slopeRiskFactor × 100)
```

Bands: **Low** <25 · **Moderate** 25–50 · **High** 50–75 · **Severe** ≥75.

### Honest caveats (useful for the viva)

- **The training data carries almost no signal.** The Kaggle *India Road
  Accident Dataset* (3,000 rows) is near-uniform: severity doesn't vary with
  weather, and 5-fold CV accuracy is **0.33, i.e. chance**. The model's output
  only spans 39–58 across all possible inputs. So it is served live as the
  spec requires, but acts as a disclosed **baseline** (25%), never stretched.
- **Maharashtra-only data was too small.** It has 89 rows, so the model is
  trained on the full national set.
- **Rule values are illustrative defaults.** Point values, weights, the
  100 mm/24 h landslide mark and the slope factors are not calibrated.
- **District history is real, official data.** Deaths per district come
  from the Highway Police's *Maharashtra Road Crash Report 2022* (a scanned
  table, transcribed; every column matches the printed totals), black spots
  from their *Black Spot 2021–23* list, population from Census 2011. Police
  units are merged into districts (Navi Mumbai → Thane, MBVV → Palghar).
- **Tapped roads use inferred attributes.** Road class from OSM, bends from
  TomTom's road geometry, slope from a ~90 m elevation model — good
  estimates, not surveyed data.
- **Coordinates were pin-verified.** Each location was checked with OSM
  Nominatim and snapped onto the road segment that TomTom reads traffic for.

Full formulas and API contracts: [`docs/TRD.md`](docs/TRD.md).

---

## Getting started

### Prerequisites

- Node.js 20+
- Python 3.11+
- Docker Desktop (running, for MongoDB)
- A free [TomTom API key](https://developer.tomtom.com/) (optional; without
  one, traffic is marked unavailable and its weight is shared across the
  other parts)

> The npm scripts use Windows paths for the Python venv
> (`ml-service\.venv\Scripts\python`). On macOS/Linux, replace that path with
> `ml-service/.venv/bin/python` in the root `package.json`.

### 1. Install

```bash
npm run setup
```

This installs the root, server and client packages, then creates
`ml-service/.venv` and installs `ml-service/requirements.txt`.

### 2. Configure

```bash
cp server/.env.example server/.env
```

Then edit `server/.env` and set `TOMTOM_API_KEY`. The other defaults work
locally:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5000` | Express port |
| `MONGO_URI` | `mongodb://localhost:27017/accident_risk` | MongoDB |
| `ML_SERVICE_URL` | `http://localhost:8000` | FastAPI model service |
| `TOMTOM_API_KEY` | — | TomTom Traffic Flow |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS |

### 3. Run

```bash
npm run dev
```

This starts MongoDB (`docker compose up -d`), then runs the model service
(:8000), API (:5000) and web app (:5173) together. Open
**http://localhost:5173**.

The 18 locations are seeded automatically when the server starts.

> Map tiles come from Stadia Maps, which needs no key on `localhost`. If you
> deploy the app anywhere else, create a free Stadia account and register the
> domain.

### Other scripts

| Command | What it does |
|---|---|
| `npm run db` | Start MongoDB only |
| `npm run dev:ml` / `dev:api` / `dev:web` | Run one service on its own |
| `npm run train` | Re-execute `notebooks/train_model.ipynb`, rewriting `ml-service/risk_model.pkl` and `model_meta.json` |
| `npm --prefix server run seed` | Re-seed the 18 locations |

---

## Deploy (free: Render + MongoDB Atlas)

`render.yaml` describes both services. One-time setup:

1. **MongoDB Atlas.** Create a free M0 cluster, add a database user, allow
   network access from `0.0.0.0/0`, and copy the connection string
   (`mongodb+srv://…/accident_risk`).
2. **Render.** Go to New → **Blueprint**, pick this GitHub repo and fill in:
   - `MONGO_URI`: the Atlas string
   - `TOMTOM_API_KEY`: your key
   - `ML_SERVICE_URL`: leave a placeholder, deploy, then set it to the
     model service's URL (e.g. `https://maharashtra-risk-ml.onrender.com`)
     and redeploy `maharashtra-risk`.
3. **Stadia Maps.** In your Stadia dashboard, add the app's domain
   (e.g. `maharashtra-risk.onrender.com`) to your property's allowed domains,
   or the map tiles won't load.

Free services sleep after ~15 min idle, so the first visit takes ~1 minute
while both wake up; the model service is pinged on boot to speed this up.
Public-link safeguards: tap-to-score is limited to 40 taps / 10 min per
visitor, and full refreshes to one per minute (TomTom free quota).



**Express** (`http://localhost:5000/api`)

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Server, Mongo and model-service status |
| GET | `/locations` | The fixed 18 locations |
| GET | `/risk` | Latest stored snapshot per location + grid (no recompute) |
| POST | `/risk/refresh` | Fetch live data, recompute all 18 + grid, store snapshots |
| GET | `/risk/:slug/history?limit=10` | Recent scores for the trend line |
| GET | `/boundary` | Maharashtra border GeoJSON |
| GET | `/districts` | Districts with 2022 crash history + black spots |
| GET | `/probe?lat=&lng=` | Score any point in Maharashtra on demand |

**FastAPI** (`http://localhost:8000`)

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Model name, CV accuracy, feature list |
| POST | `/predict` | One feature row → `{risk_score, predicted_class, class_probs}` |
| POST | `/predict/batch` | Array of rows → array of predictions |

Example `/predict` body:

```json
{
  "weather_condition": "Rainy",
  "lighting": "Dark",
  "road_type": "State Highway",
  "road_condition": "Wet",
  "traffic_control": "None",
  "location_detail": "Curve",
  "speed_limit": 60
}
```

---

## Project structure

```
├── client/                  React (Vite) + Tailwind + Motion + react-leaflet
│   └── src/
│       ├── components/      RiskMap, Rail, Toolbar, Popover, DistrictCard, DetailDrawer, BottomSheet, Legend, Icon
│       │   └── reactbits/   CountUp (from reactbits.dev)
│       ├── hooks/           useRiskData (fetch + live refresh), useMedia
│       ├── lib/             risk.js (levels, colours), why.js (reason copy), surface.js (IDW renderer)
│       └── api/             fetch wrappers for the Express API
├── server/                  Express + Mongoose
│   ├── config/              env config, the 18 locations
│   ├── data/                maharashtra.geo.json (border), districts.geo.json (+ build_districts.py, raw/ source tables)
│   ├── models/              Location, RiskSnapshot
│   ├── routes/              risk.js
│   └── services/            weather, traffic, model, scoring, grid, districts, probe, riskEngine
├── ml-service/              FastAPI + scikit-learn
│   ├── main.py
│   ├── risk_model.pkl
│   └── model_meta.json
├── notebooks/               train_model.ipynb (+ .py source)
├── docs/                    PRD.md, TRD.md, CLAUDE.md
├── accident_prediction_india.csv
└── docker-compose.yml       MongoDB
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Backend unreachable" pill | API not running. Check the `npm run dev` output. Is Docker Desktop running? |
| "Model service offline" pill | FastAPI isn't up. Run `npm run dev:ml` and check the venv is installed. |
| Traffic tile says "No TomTom data" | Missing or invalid `TOMTOM_API_KEY`, or no coverage at that point. The score still works. |
| A location shows "unavailable" | Open-Meteo didn't respond for that refresh. Press refresh. |
| Port already in use | Stop whatever is on 5173 / 5000 / 8000, or change `PORT` in `server/.env`. |

---

## Data & credits

- Accident data: Kaggle, *India Road Accident Dataset (Predictive Analysis)*
- Weather: [Open-Meteo](https://open-meteo.com/) (free, no key)
- Traffic: [TomTom Traffic Flow API](https://developer.tomtom.com/traffic-api)
- Map tiles: [Stadia Maps](https://stadiamaps.com/) Alidade Smooth · © [OpenMapTiles](https://openmaptiles.org/) · © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- State border: [geoBoundaries](https://www.geoboundaries.org/) IND ADM1
  (DataMeet / ECI), CC BY 2.5 IN, simplified; districts: geoBoundaries IND ADM2 (ODbL 1.0)
- District crash data: [Highway Traffic Police, Maharashtra](https://highwaypolice.maharashtra.gov.in/publication-type/maharashtra-road-crash-report/)
  — Road Crash Report 2022, Black Spot 2021–2023; population: Census of India 2011
- Road names/classes: [Nominatim](https://nominatim.org/) (OSM); elevation: Open-Meteo Elevation API
- UI components: [React Bits](https://reactbits.dev/) (CountUp)
