# PRD — AI-Based Dynamic Accident & Landslide Risk Prediction (MMR)

Working document for building, not a submission deliverable. Read alongside
`TRD.md` (technical spec) and `CLAUDE.md` (quick index + non-negotiables).

> **Version 2 (2026-10-20): the project is now the Mumbai Metropolitan
> Region (MMR).** After the faculty review, the app opens on MMR and the
> statewide app from v1 survives only as a toggle, kept to show what changed.
> v2 work is **planned, not built yet**. Status is tracked in §10. The
> statewide spec (§3b, §4) is kept unchanged because code comments cite it.

## 1. Problem

Faculty PS: predict accident risk dynamically from live weather + traffic
data, including landslide risk on hill roads. "Dynamic" means the score
reflects current conditions, not a static historical map.

**Faculty feedback on v1 (2026-10):**
1. **Focus on a smaller area.** Take the MMR and train the model properly
   on that region's data. Pune and Raigad are possible later.
2. **Explain why crashes happen.** Look at the last 5–6 years of data and
   find out why the major crashes happened and which factors mattered most.

v1's weak point was the model: it was trained on a near-synthetic Kaggle
file (CV accuracy 0.33 = chance), with only 28 Mumbai rows. v2 replaces it
for MMR with a model trained on **real, located MMR crash records** (§6).

## 2. Users & context

Built and demoed as a college PBL project. The implied end user is a
traffic authority (Mumbai / Thane / Navi Mumbai / MBVV traffic police,
MMRDA) or a commuter checking current risk before travel. The app should
read as a real decision-support tool, not a toy.

## 3. Scope (v2 — MMR)

**Must-have:**
- **MMR is the default view.** Region = the MMRDA-notified MMR: Mumbai
  City, Mumbai Suburban, and the MMR parts of Thane, Palghar and Raigad
  (Panvel, Uran, Karjat, Khalapur, Pen, Alibag).
- **Hotspot model trained on real MMR data** (`TRD.md` §13). Its labels are
  the official located black spots for 2021–23 plus the high-risk junctions
  and corridors in the Mumbai Traffic Police reports. Its features describe
  the road from OSM. It is validated with spatial cross-validation and
  reported honestly.
- **Live risk** for any MMR road: the model's hotspot score combined with
  live weather, live traffic, and time-of-day / season factors taken from
  real crash data (`TRD.md` §14).
- **Black spots on the map:** ~143 official MMR black spots as pins, each
  with crashes and deaths per year (2021–23).
- **Area view (~35 areas):** BMC's 24 wards plus the other MMR city
  corporations and councils. Each area is shaded by model risk and
  black-spot count, and its card shows its police unit's official 2022
  numbers (§7).
- **"Why crashes happen" panel** (§8): an in-app analysis of the last 5–6
  years. It covers who dies, when, where, the main causes, notable crashes,
  and what the model learned. Every number is sourced.
- **Tap any road in MMR** scores it on demand, with reasons.
- Landslide score (rule-based) on hill roads: Mumbai's hill slopes and the
  Raigad and Thane ghats.
- Demo-mode live-refresh toggle (`TRD.md` §8), unchanged.

**Statewide view (toggle):** the v1 app, unchanged (§3b, §4). The one
addition is major highways (§9).

**Future, only if MMR works well:** Pune, and the rest of Raigad (§11).

## 3b. Scope (v1 — statewide view, frozen)

Kept as the toggle. Do not spend time improving it beyond the highways
layer (§9).

**Must-have:**
- A fixed, curated list of ~18 locations spread across Maharashtra (Section 4)
  — not free-text geocoding.
- **Tap anywhere (added 2026-09-23):** tapping any road in Maharashtra scores
  it on demand with the same model and explanation (live weather, TomTom
  traffic, OSM road class, terrain slope from elevation, district history).
  Not stored; no text search.
- **Districts view (added 2026-09-23):** all districts shaded by official
  road deaths per lakh people (2022) with crashes, deaths and black spots.
- Live weather (+ traffic, where relevant) fetched per location.
- Accident risk score (0–100) for every location: the trained model plus
  rule-based live weather, road and traffic parts, with ranked reasons
  (`TRD.md` §4).
- Landslide risk score (0–100) for flagged locations only, rule-based.
- A statewide heatmap (interpolated from the 18 points + an 87-cell live
  weather grid, clipped to the state border) plus click-to-detail showing
  the factor breakdown behind a location's score.
- A demo-mode toggle that turns live auto-refresh on/off (see `TRD.md` §8).

**Should-have, only if time remains:**
- Last-few-snapshots trend view per location.

**Explicitly out of scope (both views):**
- User auth / login, admin CRUD panels, notifications/alerts/SMS,
  free-text location search (tapping the map is the only way to pick a
  non-curated place). Anything not listed above is scope creep —
  decline it and point back here.

## 4. Locations — statewide curated set (v1, frozen)

Coordinates **verified 2026-09-23**: each place located with OSM Nominatim,
then snapped onto the road segment TomTom matches for traffic. Biggest fixes
vs the original estimates: Kasara Ghat ~9 km (was south of the ghat),
Varandha ~7 km, Malshej ~6 km (was near Junnar), Katraj Ghat ~4 km (was at
Katraj chowk, not the ghat), Nagpur–Wardha Rd ~4 km (was off the road; now on the highway).
`slopeRiskFactor` values are reasonable estimates for demo purposes, not
sourced data — say so if asked in the viva.

| # | Location | Region | Lat, Lng (verified) | Landslide zone | Slope risk | Junction | Signal | Crossing |
|---|---|---|---|---|---|---|---|---|
| 1 | Sion Circle | Mumbai | 19.0427, 72.8635 | No | — | Yes | Yes | Yes |
| 2 | Western Express Hwy (Andheri) | Mumbai | 19.1125, 72.8544 | No | — | Yes | Yes | No |
| 3 | Eastern Express Hwy (Ghatkopar) | Mumbai | 19.0806, 72.9181 | No | — | No | No | No |
| 4 | Bandra–Worli Sea Link approach | Mumbai | 19.0347, 72.8166 | No | — | No | No | No |
| 5 | Mulund Check Naka | Mumbai | 19.1855, 72.9562 | No | — | Yes | Yes | Yes |
| 6 | Katraj Ghat / Pune-Satara Rd | Pune | 18.4150, 73.8562 | No | — | No | No | No |
| 7 | Hinjawadi IT Corridor | Pune | 18.5913, 73.7329 | No | — | Yes | Yes | Yes |
| 8 | Dwarka Circle | Nashik | 19.9942, 73.7970 | No | — | Yes | Yes | Yes |
| 9 | Zero Mile / Variety Square | Nagpur | 21.1453, 79.0810 | No | — | Yes | Yes | Yes |
| 10 | Nagpur–Wardha Road | Nagpur | 21.0599, 79.0558 | No | — | No | No | No |
| 11 | Aurangabad–Jalna Highway | Chhatrapati Sambhajinagar | 19.8707, 75.3911 | No | — | No | No | No |
| 12 | Mumbai–Goa Highway near Mahad | Konkan | 18.0854, 73.4302 | Yes | 0.55 | No | No | No |
| 13 | Malshej Ghat | Thane–Pune border | 19.3377, 73.7916 | Yes | 0.80 | No | No | No |
| 14 | Tamhini Ghat | Pune–Raigad border | 18.4482, 73.4320 | Yes | 0.75 | No | No | No |
| 15 | Bhor Ghat / Khandala (Mumbai–Pune Expwy) | Pune district | 18.7695, 73.3680 | Yes | 0.70 | No | No | No |
| 16 | Kasara Ghat (Mumbai–Nashik Hwy) | Thane–Nashik border | 19.6901, 73.4959 | Yes | 0.75 | No | No | No |
| 17 | Varandha Ghat | Pune–Konkan | 18.1107, 73.6124 | Yes | 0.65 | No | No | No |
| 18 | Amboli Ghat *(optional — far south, swap if it doesn't fit the narrative)* | Sindhudurg | 15.9589, 73.9974 | Yes | 0.85 | No | No | No |

**Static model inputs per location** (demo estimates, not sourced — live in
`server/config/locations.js`): road type (Urban / State Hwy / National Hwy),
speed limit (30–80 km/h), and location detail (junction → Intersection,
ghat → Curve, Sea Link → Bridge, else Straight Road). Signal → traffic
control "Signals", otherwise "None". `Crossing` is displayed but not modelled
(no dataset column).

6 landslide zones give the heatmap real contrast against the 12 accident-only
points; 12 non-landslide points span MMR, Pune, Nashik, Nagpur, Aurangabad,
and Konkan so the map doesn't visually cluster around Mumbai alone.

## 5. Success criteria

**v2 (MMR):**
- The app opens on MMR. The hotspot surface, black-spot pins and area view
  all load. Tapping any MMR road returns a live score with reasons within ~2 s.
- The MMR model is trained from a script and reproducible. It reports
  spatial-CV ROC-AUC, PR-AUC and precision@top-10% against a baseline,
  plus feature importance. All of it is shown in the why-panel.
- Every figure in the why-panel names its source (report + year).
- The statewide toggle still works exactly as in v1, plus the highways layer.

**v1 (statewide view), still has to hold:**
- App runs end-to-end locally: select/view all 18 locations, see live
  weather (+traffic) pulled, see a risk score computed via a live call to the
  FastAPI model, see the score reflected on the heatmap.
- Landslide score shows for the 6 flagged locations, accident score for all 18.
- Demo-mode toggle visibly changes refresh behavior without crashing either
  service.
- App survives ~5–10 minutes of continuous demo use without a manual restart.

## 6. MMR — data we have

There is **no public crash-by-crash record** for MMR (iRAD is not open, and
we have no access to raw police records). The model and the why-panel are
built from public official reports:

| Source | What it gives | Years | Status |
|---|---|---|---|
| Highway Traffic Police, *Black Spot 2021–2023*, **location-wise** list | Every black spot: police unit, police station, road (NH/SH/OR/MDR/EW), chainage, place name, **lat/lng**, **crashes and deaths per year** | 2021–23 | Downloaded (scratch). The PDF's table layout is jumbled when extracted, so it needs careful parsing plus a manual check |
| Same, district-wise list | Black-spot counts per police unit (already in `server/data/raw/`) | 2021–23 | In repo |
| Highway Traffic Police, *Road Crash Report* | Crashes, deaths and injuries per police unit (2022 already in repo), plus cause tables | 2018, 2021, 2022 | 2022 in repo; others to fetch |
| Mumbai Traffic Police annual road-safety reports (with Bloomberg Philanthropies / BIGRS) | Deaths by victim type, vehicle, time of day, day, month; **high-risk junctions and corridors** | 2019, 2020, 2023 found; 2021, 2022, 2024 to search | To fetch |
| MoRTH *Road Accidents in India* | Million-plus city tables (Mumbai, Pune, Vasai-Virar), causes, violations, time, weather | 2019–23 | To fetch |
| NCRB *ADSI* | City-wise causes (over-speeding, dangerous driving…), time of day | 2019–23 | To fetch |
| OpenStreetMap (Overpass) | Road network, class, lanes, speed limits, junctions, signals, crossings, flyovers, bus stops, land use | current | To fetch |
| Ward / corporation boundaries | BMC wards and other MMR local bodies | current | To fetch |

**MMR black spots by police unit (2021–23, official):** Mumbai City 30 ·
Navi Mumbai 30 · Raigad 26 · Thane City 21 · Palghar 14 · MBVV 13 ·
Thane Rural 9 = **143**. Palghar, Thane Rural and Raigad also cover land
outside MMR, so after clipping to the MMR border the count will be lower.

**MMR police units, 2022 (official):** 6,018 crashes and 1,839 deaths across
the seven units above. Mumbai City alone had 1,895 crashes and 371 deaths.
The same caveat about land outside MMR applies.

## 7. MMR — areas

~35 areas, from BMC's 24 wards plus the other MMR local bodies: Thane,
Kalyan-Dombivli, Navi Mumbai, Mira-Bhayandar, Vasai-Virar, Bhiwandi-Nizampur,
Ulhasnagar and Panvel corporations, plus councils and rural parts grouped
sensibly. The final list depends on the boundary files we can get.

- **Map shading:** the mean model risk across the area's road cells. The
  black-spot count and deaths (2021–23) appear on the card. Official
  per-ward crash counts don't exist publicly, so wards are **never** shaded
  by invented deaths.
- **Card:** area name, model risk, black spots and their deaths, the top
  risky roads, and its **police unit's** official 2022 crashes and deaths
  (e.g. every BMC ward → Mumbai City unit; Thane / KDMC / Bhiwandi /
  Ulhasnagar → Thane City; Navi Mumbai / Panvel → Navi Mumbai; Mira-Bhayandar
  / Vasai-Virar → MBVV), clearly labelled as unit-level.

## 8. "Why crashes happen" panel

An in-app panel covering roughly 2019–2024. Every number names its source.
Where data is missing, the panel says so rather than filling the gap.

1. **The trend:** deaths per year (Mumbai: 447 in 2019 → 374 in 2023, Mumbai
   Traffic Police reports) and MMR police units side by side.
2. **Who dies:** pedestrians, two-wheeler riders, others (2023: 151 of 374
   deaths were pedestrians). Hit-and-run share (38% of fatal crashes, 2023).
3. **When:** hour of day, day of week, month (monsoon effect).
4. **Where:** top black spots and junctions by deaths, top corridors (WEH,
   EEH, Sion–Panvel, Ghodbunder Rd, NH48 …), black-spot share by road type.
5. **Why (causes):** over-speeding, dangerous driving, drunk driving,
   wrong-side driving, no helmet/seat belt, road and weather factors —
   from the city tables in MoRTH and NCRB.
6. **Major crashes:** a few notable MMR crashes from 2019–2024, each with
   what happened and its contributing factors, cited from official or
   reputable news sources.
7. **What the model learned:** feature importance from the MMR model, i.e.
   which road features mark a hotspot, tied back to items 4–5.

## 9. Statewide view — major highways (the one v1 addition)

Highways to add:
- Samruddhi Mahamarg (Mumbai–Nagpur)
- Mumbai–Pune Expressway, plus the old Mumbai–Pune highway
- NH66 Mumbai–Goa
- NH48 Mumbai–Ahmedabad (through Palghar)
- Mumbai–Nashik–Dhule–Nagpur (Kasara ghat route)

Each highway shows:
- the highway line
- ~10 km segments coloured by live risk (same statewide composite, weather
  live, traffic assumed free-flowing like the grid; TomTom only on tap)
- its official black spots (2021–23) as pins, from the same location-wise
  list.

## 10. Status (v2)

| Item | Status |
|---|---|
| Docs updated for v2 | Done (2026-10-20) |
| Commit pending v1 changes, create `mmr` branch | To do |
| Parse black-spot location list → clean CSV, hand-checked | To do |
| Fetch Mumbai Traffic Police / MoRTH / NCRB reports, transcribe tables | To do |
| OSM roads + ward / corporation boundaries for MMR | To do |
| Train + validate MMR hotspot model | To do |
| Serve the model (`/predict/mmr`), MMR scoring | To do |
| MMR map: surface, black spots, areas, tap-to-score | To do |
| Why-crashes panel | To do |
| Region toggle (MMR default ↔ statewide) | To do |
| Highways layer in the statewide view | To do |

## 11. Future — Pune / rest of Raigad

The region is config-driven (`TRD.md` §12), so adding Pune means adding its
border, areas and labels, then retraining. Pune City, Pimpri-Chinchwad and
Pune Rural black spots (~42) are in the same location-wise list.
