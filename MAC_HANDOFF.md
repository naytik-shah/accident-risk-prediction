# Handoff for Claude Code on the Mac

Paste this whole file into Claude Code on the Mac (or point it at this file after cloning).

---

## Context

I'm moving my project, **Mumbai Region (MMR) Accident & Landslide Risk Map**, from my Windows PC to this Mac. It's a college PBL project:
React (Vite) + Express + MongoDB + a Python FastAPI / scikit-learn model service. Everything from the Windows PC is already on GitHub. Your job is to set it up and get it running here.

- **Repo:** https://github.com/naytik-shah/accident-risk-prediction (private)
- **Branch to use: `mmr`.** All current work is on it. `master` is the older v1 statewide version.
- **Latest commit on `mmr`:** `929067f`, "Sync all local work for Mac handoff"
- **Read first:** `SETUP.md` (setup guide), then `docs/CLAUDE.md` (project rules and index), `README.md`, `docs/PRD.md` and `docs/TRD.md` (Part B is the current MMR version).

## Project state

- The project moved from statewide Maharashtra (v1) to **MMR only** (v2). The statewide app stays as a frozen toggle and shouldn't be developed further.
- The v2 MMR work is done: model trained, scoring, UI, "why crashes happen" panel, highways layer.
- Ideas not done yet (see `docs/CLAUDE.md` "Open items"): 2024 Mumbai report, Thane / Navi Mumbai time-of-day data, MoRTH / NCRB cause breakdown, Pune, per-cell SHAP reasons.
- The v1 statewide model is a weak Kaggle baseline (CV about chance). This is known and disclosed in the app, not a bug to fix.

## Folders

| Folder | What it is | Port |
|---|---|---|
| `client/` | React 19 + Vite + Leaflet frontend; `/api` is proxied to :5000 | 5173 |
| `server/` | Express 5 API + Mongoose; also serves `client/dist` in production | 5000 |
| `server/data/` | Static data loaded at start-up + Python build scripts for it | — |
| `ml-service/` | FastAPI model service; loads `risk_model.pkl` (v1) and `mmr_model.pkl` (v2) | 8000 |
| `notebooks/` | Training notebooks/scripts | — |
| `docs/` | PRD, TRD, CLAUDE.md, synopsis | — |
| `docker-compose.yml` | MongoDB 7 | 27017 |
| `render.yaml` | Render.com deploy blueprint | — |
| `share.cmd` | Windows-only tunnel helper; ignore on Mac | — |

Versions on the Windows PC: Node **v24.19.0**, Python **3.14.7** (3.12 also fine), MongoDB 7 via Docker.

## What I want you to do

1. **Clone**, if it isn't cloned already:
   ```bash
   git clone -b mmr https://github.com/naytik-shah/accident-risk-prediction.git
   cd accident-risk-prediction
   ```
   Do this outside iCloud-synced folders. Then run `git config core.autocrlf input`.
2. **Check the tools**: `node -v`, `python3 --version`, `docker --version`. Tell me if any are missing; don't install system software without asking.
3. **Env files.** Create them from the templates, then **ask me for the real values**. Never commit them or put them in chat logs or files that are tracked:
   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```
   | Variable | File | Purpose |
   |---|---|---|
   | `PORT` | server | API port, `5000` |
   | `MONGO_URI` | server | Local: `mongodb://localhost:27017/accident_risk` (works as-is with Docker) |
   | `ML_SERVICE_URL` | server | `http://localhost:8000` |
   | `TOMTOM_API_KEY` | server | TomTom traffic key. Optional: without it the app runs and leaves traffic out |
   | `CLIENT_ORIGIN` | server | `http://localhost:5173` |
   | `VITE_STADIA_API_KEY` | client | Stadia map tiles. Not needed on localhost |
4. **Install:**
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   python3 -m venv ml-service/.venv
   ml-service/.venv/bin/python -m pip install -r ml-service/requirements.txt
   ```
5. **Fix the npm scripts for macOS.** The root `package.json` scripts use Windows paths (`ml-service\\.venv\\Scripts\\python`, `cd server\\data\\mmr`, `..\\`).
   - Ask me whether to (a) make them cross-platform, e.g. with a small Node helper that picks `.venv/bin/python` or `.venv\Scripts\python`, which keeps Windows working, or (b) just run the commands by hand.
   - Don't break the Windows versions without asking.
6. **Run it:**
   ```bash
   docker compose up -d                                                  # MongoDB :27017
   cd ml-service && .venv/bin/python -m uvicorn main:app --port 8000      # model :8000
   npm --prefix server run dev                                           # API :5000
   npm --prefix client run dev                                           # web :5173
   ```
   Verify `http://localhost:8000/health`, `http://localhost:5000/api/health`, then open http://localhost:5173. Check that the MMR map loads and that tapping a road returns a score.
7. **Report back:** what works, what broke and why, and anything you changed.

## Files that are NOT in the repo (only needed to rebuild data)

The app runs without any of these. The trained models (`ml-service/*.pkl`), dataset CSVs and built MMR data (`server/data/mmr/cells.json` etc.) are all committed. These are only needed for `npm run data:mmr` / `server/data/mmr/extract_osm.py`:

| File | Size | Goes in | How to get it |
|---|---|---|---|
| `western-zone-latest.osm.pbf` | 221 MB | `server/data/mmr/raw/osm/` | https://download.geofabrik.de/asia/india/western-zone-latest.osm.pbf |
| `mmr_roads.json`, `mmr_points.json`, `mmr_landuse.json`, `mmr_buildings.json` | 46 / 0.4 / 0.7 / 5.6 MB | `server/data/mmr/raw/osm/` | Regenerate with `extract_osm.py` (needs the .pbf + `ml-service/requirements-build.txt`) |
| `state_highways.json` | 7 MB | `server/data/mmr/raw/osm/` | Regenerated by `server/data/mmr/overpass.py` / highways build |
| `mtp_2019.pdf` … `mtp_2023.pdf` | 3–10 MB each | `server/data/mmr/raw/reports/` | URLs in `server/data/mmr/raw/reports/mtp_urls.txt` |

Don't download these unless I ask for a data rebuild.

## Gotchas

- **Line endings:** commit `feb054e "mmr"` is purely CRLF/LF churn (52 files, no content changes). If `git status` shows every file as modified, it's line endings. Don't mass-commit them; ask me first.
- `.gitignore` already covers `.env*` (except `.env.example`), `node_modules/`, venvs, `__pycache__`, `dist/`, `build/`, logs, `.DS_Store` and IDE folders. Keep it that way.
- Follow the non-negotiables in `docs/CLAUDE.md`. In particular, MMR is the project and the statewide view is frozen.
- Never `git push --force`. Work on `mmr`.
