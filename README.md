# Mumbai Region Risk Map

Live accident and landslide risk for the **Mumbai Metropolitan Region (MMR)**,
with a model trained on **official, located black spots** and an in-app
analysis of **why crashes happen**. **Tap any road** in the region and it's
scored on the spot from a hotspot model of its road layout, live weather
(Open-Meteo), live traffic (TomTom), and time of day and season taken from
Mumbai's real crash record. The original statewide Maharashtra app is kept
behind a toggle, plus a new major-highways layer.

Built as a college PBL project. Stack: **React (Vite) · Express · MongoDB ·
FastAPI (scikit-learn) · Leaflet + Stadia/OpenStreetMap tiles**.

> **v2 (Oct 2026): the project moved from all of Maharashtra to MMR** after a
> faculty review asked for (1) a smaller area with a properly trained model and
> (2) an explanation of why major crashes happen. Specs: [`docs/PRD.md`](docs/PRD.md),
> [`docs/TRD.md`](docs/TRD.md) (Part B).

---

## Features

**MMR view (default)**

- **Hotspot model, trained on real data.** 13.6k road stretches of ~500 m,
  labelled by the Highway Police's official black-spot list (2021–23) and
  described by OpenStreetMap features (road class, junctions, signals,
  crossings, bus stops, buildings, slope …). Validated with *spatial*
  cross-validation, a leave-one-police-unit-out check, and Mumbai Traffic
  Police junctions the model never saw. All results are shown in the app.
- **Tap any road in MMR.** Snaps to the road and scores it in ~2–3 s, with
  ranked reasons ("29 main-road junctions in this 500 m stretch"), live
  conditions, and the nearest official black spot.
- **115 official black spots** as pins, with crashes and deaths per year.
- **Areas view.** 46 areas (24 BMC wards, city corporations and councils, the
  rest of each taluka), shaded by the model and carrying their police unit's
  official 2022 numbers.
- **Why crashes happen.** Trend, who dies, when, where, charges and causes, six
  major crashes, and what the model learned, for Mumbai 2018–23. Every figure
  names its report and page; gaps are listed.
- **Landslide mode.** Rainfall × slope on hill roads (Raigad and Thane ghats,
  Mumbai's hills).
- **Demo-mode live refresh**, heatmap view, light/dark, phone layout.
- **Degrades gracefully:** if the weather feed is down or rate-limited, scores
  use the model, traffic and time of day (and the app says so).

**Live layer (v3)**

- **Accounts.** Email + password, only for reporting; viewing is open.
- **Live road reports.** Accident, heavy traffic, waterlogging, landslide,
  road work or pothole, from the phone's GPS or a tapped point. Every open map
  gets them within seconds; nearby scores rise through a separate, labelled
  part, "Live user reports (unverified)". Reports fade out on their own.
- **Still there / Gone.** Other users confirm or dismiss; three "Gone" votes
  hide a report; the reporter or an admin can remove it.
- **Share my trip.** Phones that opt in send their speed; the server turns it
  into per-road speeds (anonymous dots on the map), used as traffic where
  TomTom has none. Admins can run a labelled **simulated trip** for demos.
- **Phone demo link.** `npm run share` prints an https link to the laptop.

**Maharashtra view (toggle, the v1 app)**

- Tap-to-score anywhere in the state, 18 curated locations, an 87-cell live
  weather surface, a Districts view of official road deaths per person, and a
  landslide score for the ghat zones.
- **New: major highways.** Samruddhi, Mumbai–Pune Expressway, NH48, NH66 and
  Mumbai–Nashik–Dhule–Nagpur as ~10 km stretches coloured by live risk, with
  their official black spots.

**Deep links:** `/?view=areas`, `/?view=why`, `/?view=heat`,
`/?probe=19.1125,72.8544`, `/#bs-mumbai-city-or-25` (a black spot),
`/?region=state` (the statewide app, with all its old links).

---

## Architecture

```
React (Vite, :5173)
   │  /api  (Vite dev proxy)
   ▼
Express (:5000) ──► Open-Meteo   (MMR: one batched call, 75 points · state: 18 points + grid)
   │           ──► TomTom Flow  (whole map: tiles every 15 min · exact: on tap / card open)
   │           ──► FastAPI (:8000)  /predict/mmr/batch (v2) · /predict, /predict/batch (v1)
   ▼
MongoDB (:27017, Docker)  ← Location + RiskSnapshot (v1) and MmrSnapshot (black-spot trends)
```

- **FastAPI** loads both models once and is stateless: features in, score out.
- **Express** owns every route and the database, fetches live data, scores
  with the rules, and stores snapshots.
- Static MMR data (road cells and their features, black spots, areas, border,
  insights) is built offline by `server/data/mmr/*.py` and loaded at start-up.

---

## How the scores work

### MMR accident risk (0–100)

```
accident_risk = 0.40 × model + 0.25 × weather + 0.15 × traffic + 0.20 × time
```

| Part | Source | What raises it |
|---|---|---|
| Model | FastAPI `/predict/mmr` | how much the road stretch's layout resembles official black spots (a percentile among all MMR road stretches) |
| Weather | Open-Meteo (live) | rain intensity, wet road, low visibility, thunderstorm, gusts (night is in *time*) |
| Traffic | TomTom (live) | slowdown vs free-flow speed, road closures |
| Time | Mumbai crash record | the current hour (weekday / weekend) and month, from the Mumbai Traffic Police reports |

Black spots are the model's training labels, so they are *not* also a score
input. A missing part (weather or traffic) is dropped and its weight shared.
Bands: **Low** <30 · **Moderate** 30–50 · **High** 50–70 · **Severe** ≥70.

### Maharashtra view (v1, unchanged)

`0.375 × weather + 0.25 × road + 0.1875 × traffic + 0.1875 × district history`.
The old v1 model is a baseline trained on a near-synthetic Kaggle file (CV accuracy 0.33 =
chance), so its weight is 0: it is shown as "baseline model, not used in the score".

### Landslide risk

`min(100, rainfall_24h_mm / 100 × slopeRiskFactor × 100)`, rule-based, for the
6 ghat zones (state view) and hill roads (MMR view, slope from SRTM).

### Honest caveats (useful for the viva)

- **There is no public crash-by-crash data for MMR.** The model learns from
  *official black-spot and junction lists*, not individual crashes. A cell
  that isn't listed isn't proven safe.
- **Black-spot coordinates are rough.** 10 of the 115 in MMR have no
  coordinates in the source (placed at their police station, never used as
  labels); the rest are snapped to the nearest road and good to a few hundred
  metres.
- **Model results are modest in absolute terms** (the base rate is 0.7%): the
  numbers in the app are the honest, held-out ones, and every training round
  (including ones that didn't help) is logged in the panel.
- **The time-of-day and season factors are Mumbai-only** (the other MMR police
  units don't publish them) and the season factor shows no strong seasonality
  (the Traffic Police say so too).
- **Areas are shaded by the model, not by deaths**: no per-ward death counts
  are public.
- **Rule values in the live parts** (weather points, weights, the 100 mm
  landslide mark) are illustrative defaults, not calibrated.

Full formulas, data pipeline and API contracts: [`docs/TRD.md`](docs/TRD.md).

---

## Getting started

### Prerequisites

- Node.js 20+
- Python 3.11+
- Docker Desktop (running, for MongoDB)
- A free [TomTom API key](https://developer.tomtom.com/) (optional; without
  one, traffic is marked unavailable and its weight is shared across the
  other parts)

> The npm scripts run Python through `scripts/py.js`, which finds the venv on
> Windows, macOS and Linux. On a Mac, port 5000 is taken by AirPlay: set
> `PORT=5001` in `server/.env` and `API_PORT=5001` in `client/.env`.

### 1. Install

```bash
npm run setup
```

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
| `JWT_SECRET` | random per start | Signs log-in sessions (v3); set a long random value to keep sessions across restarts |
| `ADMIN_EMAILS` | — | Comma-separated emails that get admin rights (remove any report, simulated trip) |

### 3. Run

```bash
npm run dev
```

This starts MongoDB (`docker compose up -d`), then runs the model service
(:8000), API (:5000) and web app (:5173) together. Open
**http://localhost:5173**. The model service takes a few seconds longer than
the API to start; the app copes.

> Map tiles come from Stadia Maps, which needs no key on `localhost`. If you
> deploy the app anywhere else, create a free Stadia account and register the
> domain.

### Other scripts

| Command | What it does |
|---|---|
| `npm run db` | Start MongoDB only |
| `npm run dev:ml` / `dev:api` / `dev:web` | Run one service on its own |
| `npm run train` | Re-execute `notebooks/train_model.ipynb` (the v1 statewide model) |
| `npm run train:mmr` | Train and evaluate the MMR hotspot model (`notebooks/train_mmr_model.ipynb`); writes `ml-service/mmr_model.pkl` and `mmr_model_meta.json` **only if the round beats the previous best**. Set `MMR_NOTE`, `MMR_CANDIDATES`, `MMR_FORCE` to script rounds |
| `npm run data:mmr` | Rebuild the MMR road cells, insights and highways from `server/data/mmr/raw/` |
| `npm --prefix server run seed` | Re-seed the 18 statewide locations |
| `npm --prefix server run seed:demo` | Create a demo admin and user; their passwords are written to `server/.env` only |
| `npm --prefix server test` | Server unit tests (scores unchanged without reports, decay, trust, crowd-speed filters, auth) |
| `npm run share` | Build the app, start it, keep the Mac awake and print an https link for phones (needs `cloudflared`) |

### Rebuilding the MMR data from scratch

Everything under `server/data/mmr/` is generated by scripts in that folder
(see the docstring in each); the big raw files (the OSM extract and the report
PDFs) are not committed.

```bash
ml-service/.venv/Scripts/python -m pip install -r ml-service/requirements-build.txt
# download: the Highway Police location-wise black-spot PDF, the Mumbai Traffic Police
# reports (data.opencity.in) and Geofabrik's India Western Zone .osm.pbf into server/data/mmr/raw/
python server/data/mmr/build_blackspots.py … ; python server/data/mmr/build_areas.py … ; python server/data/mmr/extract_osm.py …
npm run data:mmr && npm run train:mmr
```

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
visitor, and full refreshes to one per minute (TomTom free quota). The
deployed model service needs `mmr_model.pkl` (committed) and nothing from
`requirements-build.txt`.

---

## API

**Express** (`http://localhost:5000/api`)

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Server, Mongo and model-service status (both models) |
| GET | `/mmr/static` | MMR border, areas, road-cell grid and black spots (cached by the browser) |
| GET | `/mmr/risk` | Latest live MMR state: cell scores, black-spot scores, areas, weather, time factor |
| POST | `/mmr/refresh` | Recompute MMR live (at most once a minute) |
| GET | `/mmr/spot/:id` | One black spot with live TomTom traffic; `/spot/:id/history` for its trend |
| GET | `/mmr/insights` | The why-panel data plus the model's evaluation |
| GET | `/probe?lat=&lng=&region=mmr` | Score any MMR point on demand (default region is the state) |
| GET | `/highways` | Statewide highways, scored stretches and black spots |
| GET | `/locations`, `/risk`, `POST /risk/refresh`, `/risk/:slug/history`, `/boundary`, `/districts` | The v1 statewide routes, unchanged |
| POST | `/auth/signup`, `/auth/login`, `/auth/logout`; GET `/auth/me` | v3 accounts (httpOnly session cookie) |
| GET | `/reports` | Active live reports (public) |
| POST / DELETE | `/reports`, `/reports/:id/vote`, `/reports/:id` | Send, vote on, remove a report (logged in) |
| GET / POST | `/trips`, `/trips/ping`, `/trips/end`, `/trips/simulate` | Trip dots and crowd speeds; share a trip; admin simulated trip |
| GET | `/live/stream`, `/live/events?since=` | Live events (server-sent events, or polled) |

**FastAPI** (`http://localhost:8000`)

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Both models' names and cross-validated metrics |
| POST | `/predict`, `/predict/batch` | v1 severity model (statewide view) |
| POST | `/predict/mmr`, `/predict/mmr/batch` | `{features, rows}` → `{hotspot_prob[], risk_score[]}` |
| GET | `/mmr/meta` | The MMR model's evaluation, importances and training history |

---

## Project structure

```
├── client/                  React (Vite) + Tailwind + Motion + react-leaflet
│   └── src/
│       ├── App.jsx          region switch (MMR default | ?region=state)
│       ├── MmrApp.jsx       the MMR screen: Live | Areas | Why
│       ├── StateApp.jsx     the v1 statewide screen (+ highways layer)
│       ├── components/      MmrMap, MmrRail, AreaCard, InsightsPanel, charts, RiskMap, Popover, DetailDrawer …
│       ├── hooks/           useMmrData, useRiskData, useMedia
│       └── lib/             risk.js (levels, colours), why.js, surface.js (IDW and cell renderers)
├── server/                  Express + Mongoose
│   ├── config/              env config, the 18 locations, regions.js
│   ├── data/
│   │   ├── mmr/             build scripts + generated MMR data (cells, areas, border, insights, black spots)
│   │   └── …                state border, districts, highways, black-spot list
│   ├── routes/              risk.js (v1 + probe + highways), mmr.js
│   └── services/            weather, traffic, scoring, probe, highways, … and mmr/ (data, score, engine)
├── ml-service/              FastAPI + scikit-learn
│   ├── main.py
│   ├── risk_model.pkl, model_meta.json          v1 model
│   └── mmr_model.pkl, mmr_model_meta.json       v2 MMR model (+ evaluation and history)
├── notebooks/               train_model.ipynb (v1), train_mmr_model.ipynb (v2, + .py source)
├── docs/                    PRD.md, TRD.md, CLAUDE.md
├── accident_prediction_india.csv   (v1 training data)
└── docker-compose.yml       MongoDB
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Backend unreachable" pill | API not running (or still starting). Check the `npm run dev` output. Is Docker Desktop running? |
| "Model service offline" pill | FastAPI isn't up. Run `npm run dev:ml` and check the venv is installed. |
| "Live weather unavailable" pill | Open-Meteo's free tier rate-limited you (or is down). Scores continue from the model, traffic and time; weather returns within the hour. |
| "MMR model not trained yet" pill | Run `npm run train:mmr` (or restore `ml-service/mmr_model.pkl`). |
| Traffic tile says "No TomTom data" | Missing or invalid `TOMTOM_API_KEY`, or no coverage at that point. The score still works. |
| Port already in use | Stop whatever is on 5173 / 5000 / 8000, or change `PORT` in `server/.env`. |

---

## Data & credits

- **Black spots & crashes:** [Highway Traffic Police, Maharashtra](https://highwaypolice.maharashtra.gov.in/):
  *Black Spot 2021–2023* (location-wise and district-wise lists) and
  *Maharashtra Road Crash Report 2022*
- **Mumbai crash statistics:** *Mumbai Road Safety Annual Reports 2019–2023*, Mumbai
  Traffic Police (Traffic Control Branch) with Bloomberg Philanthropies Initiative for
  Global Road Safety, via [OpenCity](https://data.opencity.in/dataset/mumbai-traffic-and-road-safety-reports)
- **Case studies:** reputable news reports, linked from each case in the app
- **Roads, boundaries, buildings:** © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors (ODbL), via a Geofabrik extract; Nominatim for geocoding
- **Elevation:** SRTM 90 m via [OpenTopoData](https://www.opentopodata.org/)
- **Weather:** [Open-Meteo](https://open-meteo.com/) (free, no key)
- **Traffic:** [TomTom Traffic Flow API](https://developer.tomtom.com/traffic-api)
- **Map tiles:** [Stadia Maps](https://stadiamaps.com/) Alidade Smooth · © [OpenMapTiles](https://openmaptiles.org/) · © OpenStreetMap contributors
- **v1 data:** Kaggle *India Road Accident Dataset (Predictive Analysis)*;
  state border and districts: [geoBoundaries](https://www.geoboundaries.org/) IND ADM1/ADM2
  (ODbL / CC BY 2.5 IN); Census of India 2011 population
- UI components: [React Bits](https://reactbits.dev/) (CountUp)
