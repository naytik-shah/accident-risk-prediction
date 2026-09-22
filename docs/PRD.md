# PRD — AI-Based Dynamic Accident & Landslide Risk Prediction (Maharashtra)

Working document for building, not a submission deliverable. Read alongside
`TRD.md` (technical spec) and `CLAUDE.md` (quick index + non-negotiables).

## 1. Problem

Faculty PS: predict accident risk dynamically from live weather + traffic
data, across Maharashtra, including landslide risk on hill roads. "Dynamic"
means the score reflects current conditions, not a static historical map.

## 2. Users & context

Built and demoed as a college PBL project. The implied end user is a state
traffic authority or commuter checking current risk before travel — the app
should read as a real decision-support tool, not a toy, even though it's
built in one sitting.

## 3. Scope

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

**Explicitly out of scope:**
- User auth / login, admin CRUD panels, notifications/alerts/SMS,
  free-text location search (tapping the map is the only way to pick a
  non-curated place). Anything not listed above is scope creep —
  decline it and point back here.

## 4. Locations — statewide curated set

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

- App runs end-to-end locally: select/view all 18 locations, see live
  weather (+traffic) pulled, see a risk score computed via a live call to the
  FastAPI model, see the score reflected on the heatmap.
- Landslide score shows for the 6 flagged locations, accident score for all 18.
- Demo-mode toggle visibly changes refresh behavior without crashing either
  service.
- App survives ~5–10 minutes of continuous demo use without a manual restart.
