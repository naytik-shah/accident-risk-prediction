# SETUP: moving this project to a new machine (Mac)

MargSuraksha: Mumbai Region (MMR) accident and landslide risk. MERN app plus a Python/FastAPI
model service. Full docs: `README.md`, `docs/PRD.md`, `docs/TRD.md` (Part B is v2/MMR),
`docs/CLAUDE.md` (rules and index for AI agents).

**Active branch: `mmr`.** It holds all current work. `master` is the older
v1 statewide line and is behind `mmr`.

## Tech stack and folders

| Folder | What it is |
|---|---|
| `client/` | React 19 + Vite frontend, Leaflet maps (Stadia / OSM tiles). Dev server :5173, proxies `/api` to :5000 |
| `server/` | Express 5 API + Mongoose (MongoDB). Port :5000. Also serves `client/dist` in production |
| `server/data/` | Static data loaded at start-up (geojson, black spots, `mmr/cells.json`, insights) and the Python scripts that build it |
| `ml-service/` | FastAPI + scikit-learn model service, port :8000. Loads `risk_model.pkl` (v1 statewide) and `mmr_model.pkl` (v2 MMR) |
| `notebooks/` | Training notebooks/scripts for both models |
| `docs/` | PRD, TRD, CLAUDE.md, synopsis |
| `docker-compose.yml` | MongoDB 7 on :27017 |
| `render.yaml` | Render.com deploy blueprint |
| `share.cmd` | Windows-only Cloudflare tunnel helper (ignore on Mac) |

## Versions used on the Windows machine

- Node **v24.19.0** (Render deploy uses Node 22)
- Python **3.14.7** in `ml-service/.venv` (`ml-service/.python-version` says 3.12; that one is for Render. Either works.)
- MongoDB 7 via Docker Desktop

## Install and run (macOS)

**Update (Mac setup, 2026-12):** the root scripts now run Python through
`scripts/py.js`, so `npm run setup` and `npm run dev` work on macOS as they
are. macOS AirPlay holds port 5000, so this Mac uses `PORT=5001` in
`server/.env` and `API_PORT=5001` in `client/.env`. The manual steps below
still work.

```bash
# 1. Environment files
cp server/.env.example server/.env      # then fill in real values
cp client/.env.example client/.env      # optional on localhost

# 2. Install
npm install
npm --prefix server install
npm --prefix client install
python3 -m venv ml-service/.venv
ml-service/.venv/bin/python -m pip install -r ml-service/requirements.txt

# 3. MongoDB (Docker Desktop must be running)
docker compose up -d                    # mongo on :27017

# 4. Run each part (three terminals)
cd ml-service && .venv/bin/python -m uvicorn main:app --port 8000   # model service :8000
npm --prefix server run dev                                          # API :5000
npm --prefix client run dev                                          # web :5173
```

Open http://localhost:5173. Health checks: `http://localhost:5000/api/health`,
`http://localhost:8000/health`.

Optional extras:
- Retrain MMR model: needs `ml-service/requirements-build.txt` and jupyter; see `npm run train:mmr` in `package.json`.
- Rebuild MMR data (`npm run data:mmr`): needs the raw OSM files listed below.
- Production-style: `npm --prefix client run build`, then `npm --prefix server start` serves everything on :5000.

## v3: demo accounts, tests and the phone demo link

```bash
npm --prefix server run seed:demo   # demo admin + user; passwords are written to server/.env only
npm --prefix server test            # unit tests
npm run share                       # https link for a phone (Ctrl+C to stop)
```

**Phone demo link** needs `cloudflared`. On an Apple-silicon Mac, download
`cloudflared-darwin-arm64.tgz` from https://github.com/cloudflare/cloudflared/releases
(check its sha256 against the release page), unpack it and put `cloudflared`
in `~/.local/bin`. `npm run share` builds the app, starts it (or reuses a
running `npm run dev`), keeps the Mac awake and prints the link. A brand-new
link can take a minute before your network's DNS finds it.

## Environment variables (no real values here)

`server/.env` (template: `server/.env.example`)

| Variable | Purpose |
|---|---|
| `PORT` | API port, default `5000` |
| `MONGO_URI` | MongoDB connection string. Local: `mongodb://localhost:27017/accident_risk`. Atlas `mongodb+srv://...` in production |
| `ML_SERVICE_URL` | Base URL of the FastAPI service, default `http://localhost:8000` |
| `TOMTOM_API_KEY` | TomTom Traffic Flow API key (live traffic). App still works without it; traffic is then left out |
| `CLIENT_ORIGIN` | Allowed CORS origin, default `http://localhost:5173` |

`client/.env` (template: `client/.env.example`)

| Variable | Purpose |
|---|---|
| `VITE_STADIA_API_KEY` | Stadia Maps tile key. Not needed on `localhost`; required on any deployed domain |

Copy the real values from the Windows machine's `server/.env` and `client/.env`
by hand (password manager / secure note). Do **not** commit them.

## Files NOT in the repo

**Nothing is needed just to run the app.** Both trained models
(`ml-service/*.pkl`), the dataset CSVs and the built MMR data (`server/data/mmr/cells.json` etc.)
are committed.

The following are only needed to **rebuild** the MMR data (`npm run data:mmr` /
`server/data/mmr/extract_osm.py`). They're gitignored because they're big and can be
downloaded again:

| File | Size | Path it must go to | How to get it |
|---|---|---|---|
| `western-zone-latest.osm.pbf` | 221 MB (over GitHub's 100 MB limit) | `server/data/mmr/raw/osm/` | Download from https://download.geofabrik.de/asia/india/western-zone-latest.osm.pbf (or copy via Google Drive) |
| `mmr_roads.json`, `mmr_points.json`, `mmr_landuse.json`, `mmr_buildings.json` | 46 MB, 0.4 MB, 0.7 MB, 5.6 MB | `server/data/mmr/raw/osm/` | Regenerate: `python server/data/mmr/extract_osm.py` (needs the .pbf and `requirements-build.txt`) |
| `state_highways.json` | 7 MB | `server/data/mmr/raw/osm/` | Regenerated by `server/data/mmr/overpass.py` / the highways build |
| `mtp_2019.pdf` … `mtp_2023.pdf` | 3–10 MB each | `server/data/mmr/raw/reports/` | URLs listed in `server/data/mmr/raw/reports/mtp_urls.txt` |

Training logs (`notebooks/*.log`) are also ignored; they aren't needed.

## Known issues / half-finished

- **npm scripts are Windows-only** (venv paths, `\\` separators). See above. `share.cmd` is Windows-only too.
- **Line endings:** the latest commit on `mmr` (`feb054e "mmr"`) is purely CRLF/LF line-ending churn (52 files, zero content changes when CR is ignored). If git on the Mac shows every file modified, set `git config core.autocrlf input` and do not mass-commit the churn.
- The v1 statewide model is a weak Kaggle baseline (CV about chance). This is known and disclosed in the app; it isn't a bug.
- Not done (ideas, see `docs/CLAUDE.md` "Open items" and `docs/PRD.md` §10): 2024 Mumbai report, Thane / Navi Mumbai time-of-day data, MoRTH/NCRB cause breakdown, Pune, per-cell SHAP reasons.
