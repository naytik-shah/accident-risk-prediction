# TRD — Technical Spec

Read alongside `PRD.md` (scope, locations) and `CLAUDE.md` (quick index).

## 1. Architecture

Two backend services — final, do not collapse into one:

- **Express/Node** — owns API routes, owns MongoDB, calls the ML service
  over HTTP for every risk computation. No model logic lives here.
- **FastAPI (Python)** — loads the trained model once at startup, exposes
  `POST /predict`. Stateless: features in, score out. No DB access.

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
accident_risk = 0.30·weather + 0.20·road + 0.15·traffic + 0.15·history + 0.20·model
```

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
units total). Deaths per lakh range 3.0 (Mumbai) – 19.7 (Chandrapur). Black
spots have no coordinates in the source, so they're used as district counts.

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
profile (State Highway, straight, 60 km/h), traffic assumed free-flowing
(no TomTom calls) and the cell's district history. Grid cells only paint the map; the 18 locations remain the
clickable detail points.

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

## 11. Non-negotiables

- Two services, live model — never bake weights into JS.
- Traffic, weather hazard, road hazard and landslide are rule-based parts, not trained features —
  do not feed them into `/predict`.
- Locations are the fixed 18 in `PRD.md` — no free-text geocoding.
- No auth, no admin panel, no notifications.
