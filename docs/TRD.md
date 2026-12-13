# TRD — Technical Spec

Read alongside `PRD.md` (scope, locations) and `CLAUDE.md` (quick index).

> **v2 (2026-10-21): MMR is now the project.** The MMR spec is in **Part B
> (§12–§20)** and is built. §2–§9 describe the v1 statewide view, which stays
> as a frozen toggle. Section numbers are kept because code comments cite them
> (e.g. `scoring.js` → §4). Changes to v1: §1 (two models), §4d (highways),
> §6 (new routes), §10, §11.

> **v3 (2026-12-11): accounts and live updates** are in **Part C
> (§21–§27)**. They amend §6 (routes), §8 (live push), §10 (files), §11 and
> §14 (a new, conditional score part); each amendment is marked "v3".

## 1. Architecture

Two backend services — final, do not collapse into one:

- **Express/Node** — owns API routes, owns MongoDB, calls the ML service
  over HTTP for every risk computation. No model logic lives here.
- **FastAPI (Python)** — loads the trained models once at startup.
  Stateless: features in, score out. No DB access. It serves two models:
  - `POST /predict` (+ `/batch`): the v1 severity model, used by the
    statewide view (§3).
  - `POST /predict/mmr` (+ `/batch`): the v2 MMR hotspot model (§13).

Data flow:
`React → Express → (Open-Meteo + TomTom) → Express builds feature vector
→ FastAPI /predict → Express applies traffic multiplier + landslide rule
→ Express stores RiskSnapshot → React renders heatmap.`

Both services must run locally, together, including during the demo.

## 2. Dataset & training plan

Primary dataset: Kaggle **"India Road Accident Dataset (Predictive
Analysis)"** (khushikyad001) — ~3,000 records nationwide, 2018–2023.
Described columns: state, city, year/month/day/time, severity
(Fatal/Serious/Minor), weather condition, road type, lighting, speed limit,
vehicle/driver fields.

**Verified on download (2026-09-23):**
- Actual columns: `State Name, City Name, Year, Month, Day of Week, Time of
  Day, Accident Severity, Number of Vehicles Involved, Vehicle Type Involved,
  Number of Casualties, Number of Fatalities, Weather Conditions, Road Type,
  Road Condition, Lighting Conditions, Traffic Control Presence, Speed Limit
  (km/h), Driver Age, Driver Gender, Driver License Status, Alcohol
  Involvement, Accident Location Details`.
- Maharashtra rows: **89** (< ~100) → trained on the **full national set
  (3,000 rows)**. The model generalizes across India, calibrated for
  Maharashtra via the location table in `PRD.md`.
- **The dataset is effectively synthetic/uniform:** every category is evenly
  split, severity is ~33/33/33, and severity is independent of weather
  (Clear 33% Fatal vs Stormy 33% Fatal). Cross-validated accuracy is
  **0.327 ≈ chance**. The model is still trained and served live exactly as
  specified, and this limitation is disclosed in the UI. Live weather
  intensity is applied as a rule-based multiplier after `/predict` (§4a).

Optional sanity check, not a build requirement: cross-reference the
resulting feature weights against India's official MoRTH state-wise
weather/accident proportions (via Dataful.in) — good for report credibility,
skip if short on time.

**Target variable:** this dataset's severity is 3-class (Fatal/Serious/
Minor), not binary — use that directly instead of collapsing it:
- Train the model as a 3-class classifier: Low = Minor, Medium = Serious,
  High = Fatal.
- Convert to a continuous 0–100 score for the heatmap:
  `risk_score = P(Medium)*50 + P(High)*100` (using the model's predicted
  class probabilities). This reads far better on a heatmap than three flat
  buckets.

## 3. Model feature interface — FINAL

Pipeline: `OneHotEncoder` (categoricals) + `StandardScaler` (speed) →
multinomial `LogisticRegression` (beat RandomForest on 5-fold CV). Saved as
`ml-service/risk_model.pkl`; field list in `ml-service/model_meta.json`.

| # | Field | Values | Live source |
|---|---|---|---|
| 1 | `weather_condition` | Clear / Hazy / Foggy / Rainy / Stormy | Open-Meteo WMO code (+ visibility <1 km → Foggy, <4 km → Hazy) |
| 2 | `lighting` | Daylight / Dawn / Dusk / Dark | `is_day` + ±60 min of sunrise/sunset |
| 3 | `road_type` | National Highway / State Highway / Urban Road / Village Road | static per location |
| 4 | `road_condition` | Dry / Wet (dataset also has Damaged / Under Construction) | Wet if raining now or ≥0.5 mm in last 3 h |
| 5 | `traffic_control` | Signals / None (also Signs / Police Checkpost) | static: PRD `Signal` column |
| 6 | `location_detail` | Intersection / Curve / Bridge / Straight Road | static: junction → Intersection, ghat → Curve |
| 7 | `speed_limit` | km/h | static per location |

Dropped: state/city (national training), driver + vehicle fields (not
knowable before an accident). `crossing` has no dataset column — displayed
only, not modelled.

Live inputs must be converted to match this dataset's units/format
(likely Celsius, km/h, mm — closer to Open-Meteo's native units than the
US dataset was, but confirm exact units per column once real data is open).

## 4. Accident score — weighted composite (revised 2026-09-23)

The model alone spans only **39–58** across all 20,480 possible inputs (the
dataset has ~no signal), so a multiplier on top of it could never read "Low".
The final score is a weighted sum of four explainable 0–100 parts:

```
accident_risk = 0.375·weather + 0.25·road + 0.1875·traffic + 0.1875·history + 0·model
```

**v3.1:** the v1 Kaggle model (CV accuracy 0.33 = chance) now has **weight 0**: it is still
computed and listed in the breakdown as "baseline model, not used in the score", and its old 20%
is shared over the other four parts in the same proportions (30:20:15:15). Before v3.1 the
weights were 0.30 · 0.20 · 0.15 · 0.15 · 0.20.

| Part | Source | How it's scored (points, capped at 100) |
|---|---|---|
| weather | Open-Meteo, live | rain min(mm/h ÷ 10, 1)×45 · else wet road (≥0.5 mm in 3 h) 10 · visibility clamp((5000−m)/4500)×25 · night 15 / dawn-dusk 8 · thunderstorm 15 · gusts clamp((km/h−40)/40)×10 |
| road | static, per location | geometry: ghat curve 40 / junction 30 / bridge 20 / straight 10 · speed clamp((limit−30)/60)×25 · road type NH 15 / SH 12 / urban 8 / village 10 · pedestrian crossing 10 · unsignalised junction 10 · landslide slope factor×20 |
| traffic | TomTom, live | clamp(slowdown ÷ 0.6)×100 where slowdown = (free − current)/free · road closure = 100 |
| history | official district data (§4b) | deaths per lakh people: min(dpl/20,1)×80 · black spots 2021–23: min(n/80,1)×20 |
| model | FastAPI `/predict` | `P(Serious)×50 + P(Fatal)×100`, used as-is (no stretching) |

- **Traffic is still never a model feature** — it's a separate part added
  after `/predict`.
- **Missing feed:** if TomTom fails or has no coverage (or the model service
  is down), that part is dropped and its weight is redistributed over the
  rest; the snapshot keeps `trafficAvailable: false` / `modelUnavailable: true`.
- **Explanations:** every point value is stored as a factor
  (`{label, detail, icon, points}`); `reasons` = factors ranked by
  weighted contribution, `summary` = one line naming the top two live/static
  drivers ("Moderate, mainly from dense fog and ghat hairpins."). The model's
  near-constant baseline is shown last, labelled as such.
- **Bands:** accident Low <30 ≤ Moderate <50 ≤ High <70 ≤ Severe;
  landslide Low <25 ≤ Moderate <50 ≤ High <75 ≤ Severe.
- All point values and weights are illustrative defaults — say so if asked.

Code: `server/services/scoring.js`.

## 4b. District history — official data

`server/data/districts.geo.json`, built by `server/data/build_districts.py`
from raw tables in `server/data/raw/`:

| Table | Source | Check |
|---|---|---|
| `mh_crashes_2022.csv` | *Maharashtra Road Crash Report 2022*, Highway Traffic Police — annexure "Crashes Report 2022" (45 police units; scanned PDF, transcribed) | sums = printed totals: 33,383 crashes · 15,224 deaths · 19,540 grievous · 7,699 minor |
| `mh_blackspots_2021_23.csv` | *Maharashtra Black Spot 2021–2023*, Highway Traffic Police | total 779 |
| `mh_population_2011.csv` | Census of India 2011 (Thane/Palghar split applied) | total 112,374,333 |
| boundaries | geoBoundaries IND ADM2 (ODbL 1.0), simplified | 35 units |

Police units are merged into districts (city + rural commissionerates).
Approximations: Navi Mumbai → Thane; Mira-Bhayander–Vasai-Virar → Palghar;
Mumbai City + Suburban are one police unit, so one "Mumbai" district (35
units total). Deaths per lakh range 3.0 (Mumbai) – 19.7 (Chandrapur). v1
uses the district-wise black-spot list as counts. *(2026-10-20: the
Highway Police also publish a **location-wise** list with lat/lng and
yearly crashes and deaths. v2 uses it, see §12.)*

## 4c. Tap anywhere — on-demand probe

`GET /api/probe?lat&lng` scores any point inside Maharashtra (400 outside):

1. **TomTom flow** at the point → nearest road segment: snap to it if ≤1.5 km,
   live speed/closure, and its geometry. (1 call per tap.)
2. **Nominatim reverse** (OSM) → road name, class (motorway/trunk → NH,
   primary/secondary → SH, else urban/village) and `state_district` (preferred
   over our simplified polygons near borders). Throttled to 1 req/s.
3. **Open-Meteo elevation** along ±1.5 km of the road (≈250 m steps) →
   gradient % and relief; **curvature** (°/km) from the geometry.
   - `Curve` if curvature ≥150°/km, or ≥60°/km on a hill road
   - hill road if gradient ≥4% or relief ≥120 m → landslide score enabled with
     `slopeRiskFactor = clamp(gradient/10, 0.3, 0.9)`
   - `Intersection`/`Bridge` from the road name (chowk, circle, naka, phata /
     bridge, setu, pul, flyover)
4. **Open-Meteo weather** (cached per ~5 km cell for 10 min) → same features,
   model call and composite as the fixed locations.

Speed limit ≈ TomTom free-flow speed rounded to 10 km/h. Results are cached 5
min per ~100 m. Not stored in Mongo (no trend for probes).

## 4a. Statewide coverage — live weather grid

87 points on a 0.55° (~60 km) grid inside the Maharashtra border
(`server/data/maharashtra.geo.json`, geoBoundaries ADM1, CC BY 2.5 IN,
simplified to ~1,600 vertices). Each refresh they get live Open-Meteo weather
(one batched call, cached 10 min to stay in the free quota) and the model via
`POST /predict/batch`, scored with the same composite using a generic road
profile (State Highway, straight, 60 km/h), **no traffic part** (missing, so its weight is shared;
not assumed free-flowing; no TomTom calls) and the cell's district history. Grid cells only paint the map; the 18 locations remain the
clickable detail points.

## 4d. Statewide view — major highways (v2 addition, built)

The only v2 change to the statewide view (`PRD.md` §9).

- **Geometry:** OSM ways picked by `ref` / name from the Geofabrik extract
  (`build_highways.py`), merged, clipped to Maharashtra and simplified, stored
  in `server/data/highways.geo.json`. Routes: Samruddhi Mahamarg
  (ME-2), Mumbai–Pune Expressway (MPE), NH48 (Mumbai–Ahmedabad and
  Mumbai–Pune–Kolhapur, i.e. the old highway), NH66 (Mumbai–Goa) and
  Mumbai–Nashik–Dhule–Nagpur = NH160 (Thane–Kasara–Nashik) + NH60
  (Nashik–Malegaon–Dhule) + NH53 (Dhule–Nagpur).
- **Holes (v3.2):** some OSM stretches carry no NH ref, so the routes had holes (up to 10 km on NH160 near
  Shahapur). `fill_highway_gaps.py` pairs loose line ends and adds the OSRM driving route between them (58 pieces,
  listed in `meta.gapFills`); ends that would need a U-turn or a long detour are left. On the map, every piece of a
  route takes the colour of its nearest ~10 km segment, so no part is drawn grey.
- **Segments:** cut every ~10 km (**368** in all). Each segment takes the
  weather of the nearest weather-grid point (§4a, cached, so **no extra
  Open-Meteo calls**) and the same statewide composite as the grid. The road
  profile is National Highway at 80 km/h (100 on the expressways), traffic is
  the mean TomTom tile slowdown (§19) of the MMR road cells the segment passes through, or
  `null` outside MMR / with no data (never assumed free-flowing), and history is the segment's district. There are
  **no TomTom calls per refresh** (free quota). Tapping a highway uses the
  normal probe (§4c), which does call TomTom. Scores refresh with the statewide
  refresh (`services/highways.js`).
- **Black spots:** location-wise list (§12) entries within ~1 km of a route
  (**199**), shown as dots with yearly crashes and deaths.
- Route: `GET /api/highways` → lines, scored segments, black spots.

## 5. Landslide score — rule-based, NOT a model feature

Only computed for locations where `isLandslideZone: true` (see `PRD.md` §4).
Unchanged, but the snapshot now also carries a one-line `summary`:

```
landslideScore = min(100, (rainfallLast24h_mm / 100) * slopeRiskFactor * 100)
```

The `100mm/24h` threshold is an illustrative default, not a validated
figure — state that plainly if asked, don't present it as researched.

## 6. API contracts — real examples (captured 2026-09-23)

**Open-Meteo (weather)** — one batched call for all 18 points:
```
GET https://api.open-meteo.com/v1/forecast?latitude=<18 lats>&longitude=<18 lngs>
  &current=temperature_2m,precipitation,rain,weather_code,visibility,wind_gusts_10m,is_day,cloud_cover
  &hourly=precipitation&past_hours=24&forecast_hours=0
  &daily=sunrise,sunset&forecast_days=1&timezone=Asia/Kolkata
```
Response (array, one entry per point; trimmed):
```json
{"latitude":19.36731,"longitude":73.8553,"elevation":726.0,
 "current":{"time":"2026-09-23T02:00","interval":900,"temperature_2m":22.0,"precipitation":0.00,
            "rain":0.00,"weather_code":3,"visibility":140.00,"wind_gusts_10m":24.8,"is_day":0,"cloud_cover":100},
 "hourly":{"time":["2026-09-22T01:00", "..."],"precipitation":[0.0, "...", 6.5, 2.9, 0.5]},
 "daily":{"sunrise":["2026-09-23T06:23"],"sunset":["2026-09-23T18:30"]}}
```
Units: °C, mm, m, km/h — native to the dataset's units.

**TomTom Traffic Flow** (per location):
```
GET https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=19.043,72.862&unit=KMPH&key=__
```
```json
{"flowSegmentData":{"frc":"FRC1","currentSpeed":40,"freeFlowSpeed":40,"currentTravelTime":787,
  "freeFlowTravelTime":787,"confidence":1,"roadClosure":false,"coordinates":{"coordinate":["..."]}}}
```

**Express → FastAPI**
```
POST http://localhost:8000/predict
{"weather_condition":"Rainy","lighting":"Dark","road_type":"State Highway","road_condition":"Wet",
 "traffic_control":"None","location_detail":"Curve","speed_limit":60}
→ {"risk_score":46.89,"predicted_class":"Low","class_probs":{"High":0.2965,"Low":0.3587,"Medium":0.3448}}
```
`POST /predict/batch` takes an array of the same bodies and returns an array
(used for the grid). `GET /health` returns model name, CV accuracy and the
feature list.

**Express API (for the React client)**
- `GET  /api/health` — server, Mongo, ML status
- `GET  /api/locations` — the fixed 18
- `GET  /api/risk` — latest stored snapshot per location (no recompute)
- `POST /api/risk/refresh` — fetch live data, recompute all 18 + the grid, store snapshots (concurrent calls share one run); response includes `grid`
- `GET  /api/boundary` — Maharashtra border GeoJSON
- `GET  /api/districts` — districts with 2022 crash history (§4b)
- `GET  /api/probe?lat=&lng=` — score any point on demand (§4c)
- `GET  /api/risk/:slug/history?limit=10` — trend

**v2 additions**
- `GET  /api/highways` — statewide highways, scored segments, black spots (§4d)
- `GET  /api/mmr/static` — MMR border, areas, the road-cell grid (centres, area, hill flag) and black-spot locations; cached by the browser
- `GET  /api/mmr/risk` — latest live state: `scores[]` (aligned with the cells), per-black-spot snapshots, `areas`, `weather`, `time`, `landslides`, `modelAvailable`, `weatherAvailable`
- `POST /api/mmr/refresh` — recompute (at most once a minute)
- `GET  /api/mmr/spot/:id` — one black spot with live TomTom traffic; `/spot/:id/history` — its trend
- `GET  /api/mmr/insights` — why-panel data (§17) plus the model's evaluation
- `GET  /api/probe?lat=&lng=&region=mmr` — tap-to-score inside MMR (§15); the default region is the state
- FastAPI `POST /predict/mmr`, `/predict/mmr/batch` — `{features, rows}` →
  `{hotspot_prob[], risk_score[]}`; `GET /mmr/meta` — evaluation, importances and
  history; `GET /health` lists both models' metrics

**v3 routes (Part C).** Viewing routes need no login; the others need the
session cookie (§21).
- `POST /api/auth/signup` `{name, email, password}` · `POST /api/auth/login`
  `{email, password}` · `POST /api/auth/logout` · `GET /api/auth/me` → `{user}`
  where `user = {id, name, email, isAdmin}` or `null`
- `GET /api/reports` → `{types, reports[]}` (public) · `POST /api/reports`
  `{type, lat, lng, source: gps|map, device?: {lat, lng, accuracy}, note?}` ·
  `POST /api/reports/:id/vote` `{value: still|gone}` · `DELETE /api/reports/:id`
- `GET /api/trips` → `{dots[], cells[], simulating}` · `POST /api/trips/ping`
  `{tripId, points: [{lat, lng, accuracy, t}]}` · `POST /api/trips/end` ·
  admin: `POST /api/trips/simulate`, `POST /api/trips/simulate/stop`
- `GET /api/live/stream` (server-sent events) · `GET /api/live/events?since=N`
  (the same events, for polling)

A report as the API returns it:
```json
{"id":"6b1b2965…","type":"accident","label":"Accident","icon":"warning","lat":19.0392,"lng":72.8621,
 "area":"F/N Ward (BMC)","source":"gps","gpsVerified":true,"note":"Two cars, left lane blocked",
 "still":1,"gone":0,"trust":0.9,"createdAt":1796942181035,"expiresAt":1796952981034,
 "mine":false,"myVote":null,"canRemove":false}
```

## 7. Frontend / heatmap architecture

- **Map:** Leaflet with Stadia "Alidade Smooth" / "Alidade Smooth Dark"
  raster tiles (OSM data, follows system theme). No key needed on localhost;
  a deployed domain needs a free Stadia account. The earlier CSS-filtered OSM
  tiles and blend modes were dropped because they made panning choppy.
- **Accident surface:** IDW interpolation of the 87 grid cells + 18
  locations, rendered to a canvas in Web-Mercator rows, clipped to the state
  border (`client/src/lib/surface.js`). In map view, calm areas fade out so
  only hotspots tint the map; **heatmap view** (toolbar button or
  `/?view=heat`) hides the panels and pins and shows the full surface.
- **Landslide mode:** `Leaflet.heat` glow around the 6 ghat zones.
- **Pins:** an icon disc (road geometry) with a score pill underneath, with
  clustering when pins overlap. Icons are cached so pan and zoom never rebuild
  the DOM.
- **Tapping a pin** opens a compact card anchored to it (score, weather,
  traffic, a plain-language reason, top 3 factors). "More details" opens a
  right-hand drawer (a bottom sheet on mobile) with every reason, a
  weather / road / traffic breakdown, the landslide rule, live conditions and
  the trend. The ML baseline isn't shown in the UI; it's documented here (§4).
- **Live | Districts** switch in the toolbar. Live: tap any road → probe pin
  + the same card (§4c). Districts: choropleth of deaths per lakh, tap a
  district (or pick from the ranked list) for its card.
- **Deep links:** `/#slug`, `/#slug/details`, `/?view=heat`,
  `/?probe=lat,lng`, `/?view=districts&district=Nashik`. Esc closes the
  drawer, then the card, then heatmap view.

## 8. Live-refresh design

Decision: **auto-refresh, but only while a demo-mode toggle is switched on**
— not always-on polling, not manual-only.

- Toggle OFF (default): scores are fetched once on load / on manual refresh.
- Toggle ON: re-fetch + recompute all 18 locations on an interval
  (suggest every 2–3 minutes).

Rate-limit check: TomTom's free tier allows 2,500 non-tile requests/day. At
18 locations per refresh, a 3-minute interval run for a full hour of testing
is 18 × 20 = 360 requests — comfortably inside budget even with repeated
testing across a build session.

**v3:** live *events* (reports, votes, trip speeds) are pushed as they
happen (§25). That is not polling: the server sends small messages only
when something changes. The full refresh stays behind the toggle.

## 9. Error handling summary

- Weather API fails for a location → that location's score cannot be
  computed (weather is a required model input) — mark it `unavailable` on
  the heatmap rather than showing a stale or fabricated number.
- Traffic API fails → fall back to `congestion_factor = 0`, mark
  `trafficAvailable: false`, still show the accident score (§4).
- FastAPI service down/unreachable → Express should catch the failed call
  and mark affected locations `modelUnavailable: true` rather than crashing
  the whole request.

## 10. Folder structure

```
/project-root
  /client                 React (Vite)
    /src
      /components          Heatmap, LocationDetailPanel, DemoModeToggle
      /pages
      /api                 fetch wrappers calling the Express backend
  /server                  Express/Node
    /routes
    /models                Mongoose schemas: Location.js, RiskSnapshot.js
    /services              weather.js, traffic.js, riskEngine.js (multiplier + landslide rules)
    /config
  /ml-service              FastAPI
    main.py
    risk_model.pkl
    model_meta.json
    requirements.txt
  /notebooks
    train_model.ipynb      (generated from train_model.py)
  /docs                    PRD.md, TRD.md, CLAUDE.md
  docker-compose.yml       MongoDB
  package.json             `npm run dev` starts ml + api + web
```

**v2 additions**
```
  /server/config/regions.js        region config: mmr (default), state; pune later
  /server/data/mmr/
    raw/                           downloaded sources, one folder each (large files not committed)
    build_blackspots.py, build_areas.py, extract_osm.py, build_cells.py,
    build_insights.py, build_highways.py, overpass.py     the pipeline (§12)
    blackspots_fixes.json          hand fixes, each with its reason
    blackspots_mmr.csv             parsed, hand-checked, snapped (115 rows)
    junctions_mtp_src.csv, junctions_mtp.csv   Mumbai Traffic Police junctions (names → located)
    mmr.geo.json, areas.geo.json   MMR border and the 46 areas (§16)
    cells.json                     13,642 road cells: features, labels, hold-out flags (§13)
    insights_src.json, insights.json   why-panel inputs and output (§17)
  /server/data/blackspots_state.csv, highways.geo.json   statewide black spots, highways (§4d)
  /server/services/mmr/            data.js, score.js (composite, reasons, time factor), engine.js (live state)
  /server/services/highways.js     statewide highways scoring
  /server/routes/mmr.js, /server/models/MmrSnapshot.js
  /notebooks/train_mmr_model.py    (+ .ipynb, py_to_ipynb.py) MMR model rounds (§13)
  /ml-service/mmr_model.pkl, mmr_model_meta.json, requirements-build.txt
  /client/src/                     App.jsx (region switch), MmrApp.jsx, StateApp.jsx; components: MmrMap,
                                   MmrRail, AreaCard, InsightsPanel, charts, HighwayCard, RegionToggle
```

**v3 additions**
```
  /server/models/User.js, Report.js, TripPing.js      accounts, reports (2dsphere + TTL), trip speeds (TTL)
  /server/middleware/auth.js, rateLimit.js            session cookie, requireUser / requireAdmin; limiter
  /server/routes/auth.js, live.js                     §21; reports, trips, live stream (§22–§25)
  /server/services/reports.js                         report index, trust, decay, the reports part (§23)
  /server/services/crowd.js, simulate.js              crowd speed (§24), the admin's simulated trip
  /server/services/live.js                            event stream + numbered event log (§25)
  /server/scripts/seedDemo.js                         demo admin + user (passwords go to server/.env only)
  /server/test/                                       node:test unit tests (`npm --prefix server test`)
  /scripts/share.js                                   `npm run share`: phone demo link (§27)
  /client/src/components/                             Modal, AuthDialog, AccountSheet, ReportSheet, ReportCard, LiveLayers
  /client/src/hooks/                                  useAuth, useLive, useTrip
```

## 11. Non-negotiables

- Two services, live models — never bake weights into JS.
- Traffic, weather hazard and landslide are rule-based parts, not trained
  features — do not feed them into either model.
- **MMR is the project.** The statewide view is frozen v1, and the only
  addition is the highways layer (§4d).
- MMR points: black spots + tap-anywhere. Statewide: the fixed 18 in
  `PRD.md` + tap-anywhere. No free-text geocoding in either.
- **No label leakage:** black spots / junction lists are the MMR model's
  labels, so they never also feed the MMR score as a separate part
  (they're shown on cards only).
- **No invented numbers:** every figure in the why-panel cites its source;
  missing data is shown as missing.
- No auth, no admin panel, no notifications. **v3:** accounts exist only
  to send, vote on and remove live reports and to share a trip (Part C);
  viewing stays open; there is still no admin panel and no notifications.
- **v3:** live reports and crowd speed are rule-based parts, like traffic.
  They are never model inputs or labels, and everything from users is
  labelled "unverified" (and "simulated" where it is).

---

# Part B — MMR (v2, built 2026-10-21)

Everything in Part B is implemented. The model numbers below are copied from
`ml-service/mmr_model_meta.json` as of the last training round; the file (and
the app's why-panel) is the source of truth.

## 12. MMR data pipeline

All scripts live in `server/data/mmr/`, take their inputs from `raw/` (large
raw files are not committed) and assert their own checks. Run order:
`build_blackspots.py` → `build_areas.py` → `extract_osm.py` →
`build_cells.py` → `build_insights.py` → `build_highways.py`
(`npm run data:mmr` runs the last three).

**Region.** Mumbai City + Mumbai Suburban districts and the talukas Thane,
Kalyan, Ulhasnagar, Ambernath, Bhiwandi, Vasai, Palghar, Panvel, Uran,
Karjat, Khalapur, Pen and Alibag, from OSM admin boundaries (6,597 km²).
MMRDA's region also takes in parts of Murbad, Shahapur and Wada; those are
left out. Region settings live in `server/config/regions.js`; the border is
`mmr.geo.json`.

**Black spots (the labels).** *Black Spot 2021–2023, location-wise*, Highway
Traffic Police. `build_blackspots.py` reads the PDF with pdfplumber (the
`pdftotext` layout interleaves columns and was abandoned) and:
- tracks the unit header ("n. Name", sometimes only "n") and road-type
  section (NH/SH/OR/MDR/EW), then asserts, for the seven MMR units, that the
  parsed counts per unit and road type equal the district-wise list. 772 of
  the state's 779 rows parse; 7 rows in three non-MMR groups (Dhule NH 3,
  Kolhapur OR 3, Wardha SH 1) are lost at page breaks and only matter to the
  highways layer.
- **every MMR row was checked by eye against the rendered page images.**
  `blackspots_fixes.json` records the five hand fixes: one row split across a
  page break (its numbers lost), the Vashi creek bridge's start latitude
  (60 km off), and three place names garbled by overlapping cells.
- drops coordinates that fall outside the unit's own area (+0.1°); some
  source rows put MBVV spots in Delhi or Pune. 20 MMR-unit rows ended with no
  usable coordinates: 3 are located by Nominatim name search (all outside the
  MMR border), and 17 (10 of them inside it) fall back to their police
  station and are flagged `approx_police_station`.
- Thane City prints totals for 2021–22 only (its third-year column is not
  credible: e.g. 40 deaths in a year at one junction), so its 2023 figures
  are blanked and the printed totals kept.
- Output: `server/data/blackspots_state.csv` (772 rows) and, after clipping to
  the MMR border and snapping to the road network, `blackspots_mmr.csv`
  (115 rows, 686 deaths in 2021–23).

**Mumbai Traffic Police reports 2019–2023** (OpenCity). Clean tables are
parsed by `build_insights.py` straight from the PDFs and checked against
their printed totals (hour × weekday rows add to their totals; the 2023 table
adds to 374 deaths); chart values (trend, road users, months, drink-driving,
charges) were read from the rendered pages into `insights_src.json`. The
38 high-risk and pedestrian-hit-and-run junctions across the five reports
(`junctions_mtp_src.csv`) are located by OSM name matching (where two named
roads meet) or Nominatim; 22 could be placed (`junctions_mtp.csv`) and 16 of
those are more than 300 m from any black spot: they are the **independent
hold-out** (§13).

**OSM** (`extract_osm.py`). The Geofabrik "India – Western Zone" extract,
read with pyosmium: 131,191 road ways, 13,342 points (signals, crossings, bus
stops, stations, schools, hospitals, markets, shops), 2,130 land-use
polygons, 284,693 building centroids, and 19,945 highway ways for the
statewide layer. (The public Overpass servers were overloaded; the extract is
reproducible and was done in two minutes.)

**Elevation.** SRTM 90 m from the OpenTopoData public API for cell centres
and their four neighbours (19,415 points, cached in `raw/elevation/`). The
first attempt used Open-Meteo's elevation API and exhausted its hourly quota.

## 13. MMR hotspot model

**Question it answers:** *"Is this ~500 m stretch of road the kind of place
where serious crashes concentrate?"* This matches the official black-spot
definition (a ~500 m stretch with repeated fatal/grievous crashes over three
years), so labels and cells measure the same thing.

**Unit of analysis.** Square cells of 0.005° (≈ 550 × 525 m) over MMR. A cell
is kept if its centre is inside the border and it holds ≥ 50 m of road:
**13,642 cells**.

**Labels** (`build_cells.py`).
- `1` if an exactly located black spot, snapped to the nearest road (≤ 300 m
  to a main road, else ≤ 150 m to any road), falls in the cell: **101 positive
  cells** (0.74%). Sample weight = 1 + deaths 2021–23, rescaled.
- The 10 approximate (police-station) spots are neither positives nor
  negatives: the 3 × 3 cells around each are **excluded** (33 cells).
- The 16 hold-out junction cells are excluded from training.
- A `0` means "not on an official list", not "proven safe". Some negatives are
  unlisted dangerous places, which makes the metrics conservative.

**Features** (50, all from OSM / SRTM; no weather, traffic or time
input, because the model learns *where* and the live parts add *when*):
road length per class (motorway … minor), highest class, lanes, speed limit,
divided-carriageway share, bridge/flyover length, ramps, curvature, gradient;
junctions and junctions where two main roads meet; signals, crossings, bus
stops, shops, schools/hospitals, buildings; commercial and industrial land
share; distances to the nearest station, motorway/trunk road, signal,
crossing and bus stop; and sums of the count-type features over the cell + 8
neighbours and a 5 × 5 neighbourhood. The full list with descriptions is in
`mmr_model_meta.json` (`featureDesc`).

**Evaluation** (`notebooks/train_mmr_model.py`, run as a notebook by
`npm run train:mmr`).
- **Spatial block cross-validation:** cells are grouped into ~5 km blocks;
  `StratifiedGroupKFold`, 5 folds, repeated over 3 offsets of the block
  grid. Hyper-parameters are chosen on 3 *inner* spatial folds using
  training blocks only (nested), and the probability is calibrated
  (sigmoid) on inner spatial folds. Only out-of-fold predictions are scored.
- **Metrics:** ROC-AUC, PR-AUC against the base rate, recall in the riskiest
  10% of cells, precision at k, Brier score; and the same on **main roads
  only** (secondary road or bigger), so the model can't just claim credit
  for "black spots are on big roads".
- **Candidates:** logistic regression (log-scaled, class-weighted),
  random forest, histogram gradient boosting.
- **Leave-one-police-unit-out:** train without a unit's area, test on it.
- **Independent hold-out:** the junctions above, never trained on: the
  percentile of MMR road cells the model ranks below them.
- **Importance:** permutation importance on held-out folds, and partial
  dependence for the strongest features.

**Results (selected model: logistic regression, 6 rounds logged):**

| Metric | Value |
|---|---|
| ROC-AUC (spatial CV, mean ± std over 3 offsets) | 0.957 ± 0.001 |
| PR-AUC (a coin flip scores 0.0074) | 0.188 ± 0.014 |
| Black spots in the riskiest 10% of cells | 85% |
| Main roads only: ROC-AUC / PR-AUC (chance 0.021) | 0.881 / 0.189 |
| Leave-one-police-unit-out ROC-AUC | 0.91–0.98 across the six units with ≥ 5 black spots |
| Hold-out junctions the model never saw (n = 16) | median 98th percentile; 94% in its riskiest 20% |
| Strongest features | Trunk road length; Junctions where two main roads meet; Primary road length; Share of main-road length that is a divided (one-way) carriageway; Motorway / expressway length in the cell |

Training rounds (the full history is kept in `mmr_model_meta.json` and shown in the app):

| Round | What changed | Model | ROC-AUC | PR-AUC | Top-10% recall | Outcome |
|---|---|---|---|---|---|---|
| 1 | First honest pass: OSM road features, black-spot labels, nested spatial cross-validation. | logreg | 0.953 | 0.183 | 86% | kept, then improved on |
| 2 | Cells next to a black spot left out of fitting (their coordinates are approximate), but still scored as negatives. | logreg | 0.953 | 0.173 | 85% | not kept: below round 1's 0.183 |
| 3 | Wider regularisation grid for logistic regression (C 0.002 to 0.5): round 1's best value sat at the edge of its grid. | logreg | 0.955 | 0.177 | 83% | not kept: below round 1's 0.183; the best C hit the new grid's edge again |
| 4 | 13 more OSM features: building density, ramps and slip roads, distance to the nearest signal, crossing and bus stop, and 5 x 5-cell neighbourhood sums (37 to 50 features). | logreg | 0.956 | 0.180 | 84% | not kept: no gain over round 1's 0.183 (the features are kept for round 5) |
| 5 | No death-count sample weights (every black spot counts the same), on the 50-feature set. This is the served model. | logreg | 0.957 | 0.188 | 85% | **served** |
| 6 | Pairwise feature interactions (e.g. junctions x bus stops) on the log-scaled features, strongly regularised. | logreg_inter | 0.949 | 0.193 | 85% | not kept: PR-AUC +0.006 is within the noise between block offsets, and it is less robust on unseen police units (leave-one-unit-out ROC-AUC 0.893 vs 0.945); logistic regression without interactions is simpler and kept |

How to read this honestly: PR-AUC is low in absolute terms because only 0.74%
of cells are labelled, but it is many times the base rate; the main-roads
test shows the signal isn't just road class; and the black-spot list itself
is incomplete (precision at k is capped by unlisted dangerous places).
Logistic regression beats the tree models: with 101 positives the extra
flexibility overfits. Its best regularisation sat at the edge of the grid in
two rounds, i.e. the signal is diffuse over many correlated features.

**Output.** `hotspot_prob` (calibrated) and `risk_score` = its percentile among
all MMR road cells (0–100, from the saved quantiles), so the map uses the
full range. Black-spot cells were training positives, so they score high by
construction; the cards say so.

**Per-cell reasons** (`server/services/mmr/score.js`). The features where the
cell is in the top 20% of MMR (or the bottom 20% for "distance to" features),
taken in order of the model's permutation importance, one per idea, as plain
phrases ("29 main-road junctions in this 500 m stretch"). They share the
model part's points in proportion to importance.

**Serving.** FastAPI loads `mmr_model.pkl` and `mmr_model_meta.json` if
present (the statewide view works without them). `POST /predict/mmr/batch`
takes `{features, rows}`, checks the feature list against the meta, and
returns `hotspot_prob[]` and `risk_score[]`. Express reads `/mmr/meta` and
sends exactly the model's columns of `cells.json`.

## 14. MMR accident score

### 14.0 v3.2: road colour + live arrow (the default)

The old 0–100 composite (§14.1) hid two different things in one number. v3.2 shows them apart.
`CALIBRATION=legacy` brings the old composite back (for before/after screenshots); the default is `new`.
Code: `server/services/mmr/multipliers.js`.

```
road multiple = hotspot probability / base rate            (1.0 = an average road)
live multiple = road multiple × time × weather × traffic × reports
```

- **Base rate** = 0.00743 (`base_rate` in `ml-service/mmr_model_meta.json`: the share of road cells that are black spots).
- **Map colour = the road multiple:** green < 1×, yellow 1–2×, orange 2–4×, red ≥ 4×. Measured on the 13,642
  cells: 84.8% green, 5.0% yellow, 4.2% orange, 5.9% red (the model's stored quantiles say 85 / 5 / 4.5 / 5.5).
  Live conditions do not repaint the map by default; they show on the card. A **"Live now"** switch in the legend colours
  every road by its live multiple instead (`liveScores` in `/api/mmr/risk`: road × the hour × the nearest weather point × the
  whole-map traffic tile × accident reports within 150 m; refreshed with each refresh, not patched by live reports).
- **Card:** the base colour, "Road risk: 2.0× an average road", an arrow line ("↑ ×1.4 now: night + rain"; ↑ if the
  four live multipliers multiply to more than 1.1, ↓ if below 0.9, else "normal right now"), and
  "Live risk now: 2.8× an average road".
- **time** = `hourRel × monthRel` from `insights.json` (`scoreFactors`; weekday and weekend hour curves), used as they
  are. The old `0.7 / 0.3` mix is gone.
- **weather, traffic, reports:** relative risks from the research summary (`Claude outputs/Claude.pdf`, page 9). Default
  column = **all crashes** (`SEVERITY=fatal` switches to the fatal/serious column, where a jam *lowers* risk).

| Condition | All crashes | Fatal/serious |
|---|---|---|
| Dry, no rain in the last 3 h | 1.0 | 1.0 |
| Wet road (rain stopped within 3 h) | 1.1 | 1.0 |
| Light rain (0.1–2.5 mm/h) | 1.3 | 1.2 |
| Moderate rain (2.5–7.6 mm/h) | 1.7 | 1.4 |
| Heavy rain (≥ 7.6 mm/h), capped | 2.0 | 1.6 |
| Visibility < 1 km | 1.2 | 1.8 |
| Darkness (twilight hours only) | 1.3 | 1.5 |
| Traffic speed ratio ≥ 0.8 (free) | 1.0 | 1.0 |
| Speed ratio 0.5–0.8 | 1.2 | 1.0 |
| Speed ratio 0.25–0.5 | 1.6 | 0.8 |
| Speed ratio < 0.25 (stop-and-go) | 1.8 | 0.6 |
| Accident report within 150 m | 1.5 *(placeholder)* | 1.5 *(placeholder)* |

- **Speed ratio** = 1 − slowdown (§19): the exact TomTom call, else the tile, else trip speeds, else a reported jam
  (counted as ratio 0.4, a placeholder). No traffic data = ×1.0 *and* "not checked" on the card, never "free-flowing".
  A road closure has no multiplier (the research has none).
- **No double counting** (from the research): darkness counts only in the twilight hours 06, 07, 18, 19 IST because the
  hour curve already contains the hours that are dark all year; fog and darkness use the larger of the two, not the
  product; when the speed ratio is below 0.5 rain counts one step lower (heavy → moderate).
- **Left out:** "first rain after a dry spell ×1.5" needs days since the last rain, which we do not store. Other report
  types (landslide, waterlogging, road work, pothole) count 1.0 until they have values.
- **Honest caveat:** the studies are mostly Western. Indian studies often find heavy monsoon rain *lowers* crash counts,
  which is why heavy rain is capped at 2.0. Fog and congestion are the weakest. These are estimates, not Mumbai measurements.
- **Statewide view:** unchanged (§4 composite and the 30/50/70 bands).
- The Areas view still shades areas by the average model percentile (a ranking), as before.

### 14.1 The legacy composite (`CALIBRATION=legacy`)

```
accident_risk = 0.40·model + 0.25·weather + 0.15·traffic + 0.20·time
```

| Part | Source | Scoring |
|---|---|---|
| model | FastAPI `/predict/mmr` (§13) | the cell's `risk_score` (percentile) |
| weather | Open-Meteo, live | as §4 weather **without** the night / twilight points (they are in `time`) |
| traffic | TomTom, live | the road's slowdown `s = (free-flow − current) / free-flow`, scored as §4. Whole map: TomTom Traffic Flow tiles every 15 min (§19). Exact: the Flow Segment call on tap / card open, which wins when it answers. `null` (never 0) where TomTom has nothing |
| time | Mumbai crash record (`insights.json` → `scoreFactors`) | `time = clamp((0.7·hourRel + 0.3·monthRel − 0.5)/1.5)×100` |

- `hourRel` = deaths in that hour ÷ the mean hour, from the 1,559 Mumbai road
  deaths in the 2019–21 and 2023 hour × weekday tables, weekday and weekend
  separately, smoothed with a 3-hour circular moving average. `monthRel` =
  fatal crashes in that month ÷ the mean month, from 2022–23 (2021 left out:
  the report ties its April dip to COVID restrictions). Both are 1.0 for an
  average hour or month. The month factor is weak (the report finds no clear
  seasonality).
- Same factor / reason format and bands as §4.
- **Missing parts:** if weather or traffic is unavailable it is dropped and
  its weight shared over the others (weather is not a model input here, so
  unlike v1 it doesn't blank the score). With neither model nor weather a
  cell has no score. The snapshot carries `weatherAvailable`, and the UI shows
  a notice when the weather feed is down.
- **No history part:** black spots are the model's labels, so they can't also
  be an input (leakage). They are shown on cards only.
- Weights were the user's choice (model-led). They are not calibrated
  against outcomes.
- **v3:** a fifth part, `reports` (weight 0.15), applies only where live
  reports are within 750 m (§23); elsewhere it is `null`, dropped, and the
  score is exactly the four-part score above. Where TomTom has no data,
  crowd trip speed (§24) fills the `traffic` part.

## 15. Tap anywhere in MMR

`GET /api/probe?lat&lng&region=mmr` reuses the §4c flow (TomTom snap →
Nominatim → SRTM terrain along ±1.5 km), then: weather from the MMR weather
grid (no extra Open-Meteo call) → the road cell under the snapped point (or
the nearest road cell) → its features → `/predict/mmr` → the §14 composite.
The response adds the cell's area and police unit and the nearest official
black spot within 1 km. Points outside MMR return a 400 telling the user to
switch to the Maharashtra view. Hill roads (terrain gradient ≥ 4% or relief ≥
120 m) also get the §5 landslide score. Results are cached 5 minutes per
~100 m, and taps are limited to 40 per 10 minutes per visitor.

## 16. MMR areas

**46 areas** (`build_areas.py`): 24 BMC wards (OSM admin level 10), 10 urban
bodies (level 8), and 12 rest-of-taluka areas (taluka minus the urban
bodies, kept if ≥ 4 km²), clipped to the border and simplified (~60 m). Each
carries its police unit's official 2022 crashes, deaths, grievous and minor
injuries (`mh_crashes_2022.csv`), labelled as unit-level. The server adds the
mean and 90th-percentile model `risk_score` over the area's road cells and
the mean live score. The choropleth uses the mean model risk; no per-area
death counts are shown because none exist publicly.

## 17. Why-panel data (`insights.json`)

Built by `build_insights.py` from the reports (§12), one block per section of
`PRD.md` §8, each with `source` and `page`. The script asserts totals (trend
checks against the report text, road users vs deaths, months vs fatal crashes,
hour × weekday rows vs totals, corridor deaths + serious injuries = total,
the impacting-vehicle table's total = 374). Case studies carry their sources
and are located by Nominatim name search or by an official black spot. `gaps`
lists what the data can't tell us and is shown at the bottom of the panel.
`GET /api/mmr/insights` returns it together with the model's evaluation.

## 18. Frontend (v2)

- **Region toggle** in the toolbar: **MMR** (default) | **Maharashtra**
  (`?region=state`; every v1 link works under it). Two apps behind one
  switch: `MmrApp.jsx` and `StateApp.jsx` (the v1 App, with the highways
  layer).
- **MMR views:** Live (cell surface, tap to score; black spots are a neutral dark-grey
  diamond with a white "!", never a risk colour, shown by the "History: black spots
  2021-23" switch in the ⋯ menu: off in Live, on in Areas and Why; clustered at low zoom) ·
  Areas (choropleth, ranked list, area card) · Why (the panel: a left column
  on desktop, the bottom sheet on a phone). Landslide mode and the heatmap
  view are as in v1. Selecting a pin or area flies the map there and
  places the card clear of the panels.
- **Surface:** each cell is drawn as its own ~500 m square on a canvas
  (`renderCells` in `lib/surface.js`), clipped to the border. Calm cells fade
  in the map view; the heatmap view shows everything.
- **Charts** (`components/charts.jsx`): hand-rolled SVG (no library): thin
  marks, a 4 px rounded bar end, 2 px lines, hover tooltips, a legend for two or
  more series, end labels that step aside rather than collide, text in text
  colours. The four series colours (`--series-1…4` in `index.css`) are the
  validated reference palette, checked in light and dark.
- **Phones:** the toolbar stacks into two rows; the bottom sheet carries the
  rail, the card details and the why-panel.

## 19. MMR refresh & quotas

- **Weather:** one batched Open-Meteo call for **75** points on a 0.1° grid
  inside (or within half a step of) the border, cached 10 minutes. Each road
  cell and black spot uses its nearest point. A failed fetch keeps the last
  good data and is not retried for a minute (Open-Meteo's free tier can
  rate-limit); if there never was any, scores run without weather (§14).
- **Model:** `/predict/mmr/batch` over all 13,642 cells on each refresh.
- **TomTom, whole map (v3.1):** every 15 minutes `tiletraffic.js` fetches the Traffic
  Flow **vector tiles** at zoom 11 (`/traffic/map/4/tile/flow/relative/11/x/y.pbf`) for
  the 35 tiles that hold a road cell. Each road line carries `traffic_level`, the current
  speed as a fraction of free-flow speed (0–1), and `road_closure`. Every road cell
  crossed by a line gets `s = 1 − level` (length-weighted over both directions; closed
  roads count as closed), used as the traffic part on the map surface and on black-spot
  cards. A cell no line crosses, or whose tile failed for more than 35 minutes, has
  `null` traffic — never 0. The tiles carry no confidence value, so it is stored as
  `null` for tile data; the exact call keeps TomTom's own `confidence`. Live values
  sit in memory next to `cells.json` (which is built offline and stays static) and are
  copied to `server/.cache/` so a restart does not spend requests.
- **TomTom, exact:** the Flow Segment Data call on tap or when a black-spot card opens,
  cached 5 minutes. It wins over the tile value for that road.
- **TomTom free tier (docs.tomtom.com/pricing, Dec 2026) is monthly:** 200,000 tile
  requests and 20,000 Flow Segment Data requests. Zoom 11 uses 35 × 96 = 3,360 tile
  requests a day (about 104,000 a month, 52%). `tomtomQuota.js` counts every request on
  disk and refuses new ones at 190,000 tiles / 18,000 segment calls a month. Zoom 12
  would need about 4× as many tiles (too many); zoom 11 shows main and connecting roads only.
- **Mongo:** one `MmrSnapshot` per black spot per refresh (for the trend line
  on its card, expiring after 30 days); the surface is kept in memory.
- `POST /api/mmr/refresh` recomputes at most once a minute; a refresh takes a
  few seconds.

## 20. Approximations and known gaps

Stated in the UI or the docs where they matter:
- No crash-level data: the model learns from official black-spot and junction
  lists (incomplete: unlisted places are treated as negatives).
- 10 of 115 MMR black spots are at police-station coordinates (never labels,
  drawn dim); the other coordinates are good to a few hundred metres.
- Thane City's black-spot totals cover 2021–22 only.
- 7 non-MMR black-spot rows were lost at PDF page breaks (highways layer
  only); NH48 and NH53 etc. are clipped to Maharashtra.
- The border omits the Murbad / Shahapur / Wada parts of MMRDA's region.
- Time-of-day and month factors are Mumbai-only and the season effect is
  weak; the 2022 hour table mixes deaths and injuries so it is left out; the
  2024 report was not available.
- Mumbai's per-ward crash data is not public: areas are shaded by the model.
- SRTM at 90 m with a 550 m cell gives a coarse slope: the landslide glow
  marks 2,234 cells at ≥ 8% and is an estimate.
- Open-Meteo's free tier can rate-limit; the app degrades as described in §14.
- The live-part point values and all weights are illustrative defaults.


---

# Part C — accounts and live updates (v3, built 2026-12-11)

Faculty asked for authentication and live updates (`PRD.md` §1, §3c). Both
live in Express; FastAPI and the trained model are unchanged.

## 21. Accounts

- `User`: `email` (unique, lower-case), `name` (≤ 60), `passwordHash`
  (bcrypt, cost 10), `createdAt`. Passwords need 8+ characters.
- Session: a JWT (HS256, 7 days) in an **httpOnly, SameSite=Lax** cookie
  `mmr_session`, `secure` when the request came over https (`trust proxy` is
  on, so this works behind Render or the tunnel). The page only ever sees
  `{id, name, email, isAdmin}`.
- `JWT_SECRET` in `server/.env`; if it is missing (or still the
  `change_me…` placeholder) a random one is used and sessions end on restart.
- **Admin** = an email listed in `ADMIN_EMAILS` (comma-separated). Admins can
  remove any report and run the simulated trip. No admin panel.
- Limits: 10 sign-up / log-in tries per 10 minutes per IP; log-in failures
  return one generic message.
- `npm --prefix server run seed:demo` creates `admin@demo.test` and
  `user@demo.test` with generated passwords written only to `server/.env`.

## 22. Live reports

| Type | Lifetime | Points |
|---|---|---|
| accident | 45 min | 100 |
| landslide / debris | 2 h | 100 |
| waterlogging | 1 h | 80 |
| heavy traffic | 15 min | 60 |
| road work / closure | 2 h | 50 |
| pothole / bad road | 24 h | 40 |

Short by design (v3.2): each "Still there" vote restarts the clock, so a report that is still true stays up and one
nobody confirms leaves quickly. Pothole stays 24 h because potholes last for days.

- A report must be inside MMR and near a mapped road cell (`cellAt`); it
  stores the cell and its area.
- **GPS-verified:** sent from the phone's location with accuracy ≤ 100 m and
  the phone within 300 m of the point.
- The same person reporting the same type within 200 m while theirs is still
  active gets "already reported" (409).
- **How long a report lasts.** `expiresAt` = the time of the LATEST "still
  there" vote + the type's lifetime (`expiryFor`); with no such vote it is
  `createdAt` + lifetime. There is no maximum. "Gone" votes never move it.
  Example: heavy traffic reported at minute 1 and confirmed at minute 2 ends at
  minute 17.
- **One incident per place.** Reports of the same type within 200 m are merged
  when read (`incidentsOf`): the map shows one pin that keeps the oldest
  report's id and place, and the card says "reported by N people".
- Votes: "still" or "gone", one per user per report (a new vote replaces the
  old one), never on your own report. Hidden when gone ≥ 3 and gone > still.
  The reporter or an admin can remove it.
- Limits: 5 reports and 30 votes per 10 minutes per user.
- Storage: MongoDB (2dsphere index; a TTL index deletes it at `expiresAt`)
  and an in-memory index loaded at start-up; a sweep every 30 s expires them
  live.

## 23. The reports part (amends §14)

For a point, every active report within **750 m** adds:

```
points = typePoints × freshness × reach × trust
freshness = 1 → 0, linearly over the report's lifetime counted from the last
            "still there" vote (so it is 0 at expiry)
reach     = 1 within 150 m → 0 at 750 m
trust     = clamp(0.6 + 0.2·gpsVerified + min(0.3, 0.1·still) − 0.25·gone, 0.1, 1)
reports   = min(100, Σ points)        (null when there are none)
```

**Merged incidents.** Points do not add across people. An incident (same type,
within 200 m, §22) counts once, at its strongest report's points (freshest ×
most trusted). Its trust is the strongest report's trust + 0.1 for each extra
distinct reporter, capped at 1.0. The sum above is over incidents.

**Heavy traffic is not a reports-part item.** Heavy-traffic incidents are
excluded from `reports` and instead feed the **traffic** part as crowd evidence
(`trafficEvidence`, same shape as §24's crowd part), so traffic is never counted
twice. Real TomTom data wins where there is any; where there is none, the
stronger of trip speeds (§24) and a heavy-traffic report is used.

Each report becomes a ranked reason in the §4 format, e.g. "Accident reported
12 min ago — 130 m away · 1 confirmed · GPS-verified · unverified user report".
The breakdown shows the row "Live user reports (unverified)" only when the part
exists, and the card lists a report reason first. Weights, points, lifetimes
and distances are illustrative defaults. Unit test: with no reports, every
score equals the four-part v2 score.

## 24. Share my trip → crowd speed

- The phone (page open, after a privacy notice) sends `{lat, lng, accuracy,
  t}` every ~10 s in batches; the screen is kept on (Wake Lock) where allowed.
- Speeds come from consecutive points 3–120 s apart, accuracy ≤ 50 m, under
  150 km/h, and only once the trip has moved ≥ 200 m in the last 5 minutes
  (so waiting or parking doesn't read as a jam). Each speed is credited to
  the 500 m road cell it was measured on.
- Per cell: the **median** speed over the last 15 minutes vs what the road
  should allow (the cell's mapped speed limits, clamped 20–100, else 40 km/h).
  `slowdown = (expected − speed) / expected`; `traffic = clamp(slowdown / 0.6)
  × 100` (0 below 5%), the same shape as the TomTom part.
- Used as the traffic part **only where TomTom has no data**: the map surface
  and black-spot pins (which never call TomTom), and taps where TomTom fails.
  Real TomTom data wins on a tap.
- Privacy: other people see an anonymous dot and its speed, never a name.
  Points (`TripPing`) are deleted after 30 minutes (simulated: 15).
- **Simulated trip (admin):** a server-side drive of 9 waypoints Thane → Sion
  on the Eastern Express Highway, replayed 6× faster than real time with set
  speeds (55 → 9 km/h near Vikhroli → 35). Tagged `simulated` in the data,
  the dot, the reason ("… from 1 trip (simulated)") and the notice.

## 25. Live push (amends §8)

- `GET /api/live/stream`: server-sent events, no extra library. Events:
  `hello`, `report:new|update|remove` (the public report, no user ids),
  `surface:patch` (`{scores: [[cellIndex, score]…], blackspots: {id:
  snapshot}}` for cells and black spots near the change), `trips` (`{dots,
  cells}`), and a `ping` every 20 s.
- After any change the server re-scores only nearby cells (`applyLive`,
  using the last refresh's model / weather / time inputs) and black spots;
  the page merges the patch into the surface.
- An open road card is re-scored from the server's cached inputs (no new
  TomTom or weather call); an open black-spot card is re-fetched.
- **Fallback:** every event is also numbered and the last 300 are kept. If
  the stream goes quiet (no `hello` in 6 s, or nothing for 45 s) the page
  polls `GET /api/live/events?since=N` every 3 s instead. This matters on the
  phone demo link: Cloudflare quick tunnels hold event streams back.

## 26. Privacy and abuse

- Viewing needs no account; accounts hold only name, email and a hash.
- Reports carry no user name in public; the API says only `mine` / `myVote`
  / `canRemove` for the viewer.
- Everything from users is labelled unverified, fades out, and can be voted
  down; limits per §21–§22; inputs are validated server-side (bounds, types,
  note ≤ 140).
- Trip points expire after 30 minutes; there is no trip history.
- Known limit: reports and trips are also held in one server's memory, so
  v3 assumes a single API instance.

## 27. Phone demo link

`npm run share` (`scripts/share.js`): builds the client, starts the
database, model service and API in production mode (or reuses them if the
API already answers), keeps the Mac awake with `caffeinate -dims` while it
runs, and opens a Cloudflare quick tunnel (`cloudflared tunnel --url
http://localhost:<PORT>`) whose https link it prints. The API serves the
built page on the same port. https matters: phones only give a page GPS on
a secure link. The link changes each run, needs no Cloudflare account, and
stops with Ctrl+C. `cloudflared` is found on the PATH, in `~/.local/bin`, or
via `CLOUDFLARED=`.
