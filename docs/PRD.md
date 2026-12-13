# PRD — AI-Based Dynamic Accident & Landslide Risk Prediction (MMR)

Working document for building, not a submission deliverable. Read alongside
`TRD.md` (technical spec) and `CLAUDE.md` (quick index + non-negotiables).

> **Version 2 (2026-10-20): the project is now the Mumbai Metropolitan
> Region (MMR).** After the faculty review, the app opens on MMR and the
> statewide app from v1 survives only as a toggle, kept to show what changed.
> v2 is **built** (status and known gaps in §10). The statewide spec (§3b, §4)
> is kept unchanged because code comments cite it.

> **Version 3 (2026-12-11): accounts and live updates.** After the second
> faculty review, logged-in users can send **live road reports** (accident,
> heavy traffic, waterlogging…) that every open map receives within seconds,
> confirm or dismiss other people's reports, and **share a trip** so phone
> speeds fill in traffic where TomTom has none. Viewing never needs an account.
> Scope: §3c; criteria: §5; status: §10b; technical spec: `TRD.md` Part C.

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

**Faculty feedback on v2 (2026-12):**
3. **Add an authentication module.**
4. **Make it live.** The map should update by itself when something
   happens on the road, not only when a timer or button refreshes it.

v3 answers both together (§3c): an account is what lets a person report
what they see, and their reports and trips are what make the map live.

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
- **Black spots on the map:** the 115 official black spots inside MMR as pins
  (143 are listed for the MMR police units; see §6), each with crashes and
  deaths per year (2021–23).
- **Area view (46 areas):** BMC's 24 wards plus the other MMR city
  corporations, councils and the rest of each taluka. Each area is shaded by model risk and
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
- User auth / login, admin CRUD panels, notifications/alerts/SMS (v1 only:
  v3 adds accounts and live reports to the MMR view, §3c),
  free-text location search (tapping the map is the only way to pick a
  non-curated place). Anything not listed above is scope creep —
  decline it and point back here.

## 3c. Scope (v3 — accounts and live updates, MMR only)

- **Accounts:** email + password sign-up / log in. Needed only to report,
  vote or share a trip; looking at the map stays open to everyone.
- **Live reports:** six types (accident, landslide / debris, waterlogging,
  heavy traffic, road work / closure, pothole / bad road), placed from the
  phone's GPS or by tapping the map, with an optional 140-character note.
  Each fades out after a lifetime that suits its type (15 min for traffic, 45 min for an
  accident, up to 24 h for a pothole; each "Still there" vote restarts it).
- **Moderation:** other users mark a report "Still there" or "Gone"; three or
  more "Gone" votes (outnumbering "Still there") hide it. The reporter and
  admins (emails listed in `server/.env`) can remove it.
- **Score:** a new, clearly labelled part, **"Live user reports
  (unverified)"**, applies only where reports are near. Everywhere else the
  score is exactly the v2 score.
- **Live push:** new reports, votes and trip speeds reach every open map
  within about a second (3 s on the phone demo link), re-colouring the
  nearby surface and re-scoring any open card. The full refresh stays behind
  the Live switch (§3, `TRD.md` §8).
- **Share my trip (m-Indicator style):** with a privacy notice first, the
  phone sends its position every ~10 s; the server turns that into speeds per
  500 m road stretch, used as traffic where TomTom has no data. Others see an
  anonymous dot only.
- **Simulated trip (admin, demo only):** a labelled drive Thane → Sion on the
  Eastern Express Highway with a jam near Vikhroli, so the feature can be
  shown without a car. Its data says "Simulated" everywhere.
- **Phone demo link:** `npm run share` gives an https link (Cloudflare quick
  tunnel) so a phone can use GPS against the laptop's server.
- **Not in v3:** push notifications / SMS, photo uploads, password reset by
  email, social login, a separate admin panel, reports in the statewide view.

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

**v3 (accounts and live updates) — met on 2026-12-11 (see §10b):**
- With no reports or trips, every MMR score is identical to v2 (unit test).
- A report sent from one browser appears on another within seconds, raises
  the nearby score and shows as its own breakdown row, labelled unverified.
- Votes, hiding and removal work as in §3c; limits stop floods (5 reports
  and 30 votes per 10 minutes per user; 10 log-in tries per 10 minutes).
- A shared or simulated trip shows a moving dot and road speeds, labelled
  simulated where it is.
- `npm run share` gives a working https link; the existing UI is unchanged
  apart from the new Report and account buttons.

**v2 (MMR) — all met on 2026-10-21 (see §10):**
- The app opens on MMR. The hotspot surface, black-spot pins and area view
  all load. Tapping any MMR road returns a live score with reasons in ~2–3 s.
- The MMR model is trained from a script (`npm run train:mmr`) and
  reproducible. It reports spatial-CV ROC-AUC, PR-AUC and top-10% recall
  against the base rate, plus feature importance, a leave-one-police-unit-out
  check and an independent junction check. All of it is shown in the
  why-panel. The numbers are in `TRD.md` §13.
- Every figure in the why-panel names its source (report + page); gaps are
  listed in the panel.
- The statewide toggle works exactly as in v1, plus the highways layer.

**v1 (statewide view), still holds:**
- App runs end-to-end locally: select/view all 18 locations, see live
  weather (+traffic) pulled, see a risk score computed via a live call to the
  FastAPI model, see the score reflected on the heatmap.
- Landslide score shows for the 6 flagged locations, accident score for all 18.
- Demo-mode toggle visibly changes refresh behavior without crashing either
  service.
- App survives ~5–10 minutes of continuous demo use without a manual restart.

## 6. MMR — data

There is **no public crash-by-crash record** for MMR (iRAD is not open, and
we have no access to raw police records). The model and the why-panel are
built from public official reports:

| Source | What it gives | Years | Status |
|---|---|---|---|
| Highway Traffic Police, *Black Spot 2021–2023*, **location-wise** list | Every black spot: police unit, police station, road, chainage, place name, **lat/lng**, **crashes and deaths per year** | 2021–23 | **Used.** Parsed with pdfplumber; every MMR row checked against the page images (`TRD.md` §12) |
| Same, district-wise list | Black-spot counts per police unit | 2021–23 | Used as the parser's count check |
| Highway Traffic Police, *Road Crash Report* | Crashes, deaths and injuries per police unit | 2022 | **Used** for the area cards (2018 and 2021 reports exist but aren't used) |
| Mumbai Traffic Police annual road-safety reports (with Bloomberg Philanthropies / BIGRS) | Deaths by road user, vehicle, hour × weekday, month; **high-risk junctions and corridors**; hit-and-run; drink-driving; charges filed | **2019, 2020, 2021, 2022, 2023** (all found on OpenCity) | **Used** for the why-panel, the time/season score factors, and the junction hold-out. The 2024 report wasn't available |
| MoRTH *Road Accidents in India*; NCRB *ADSI* | City-wise causes, violations | 2019–23 | **Not used.** The Mumbai reports already carry the Mumbai-level cause data, and these two don't give usable city-level cause data for Thane, Navi Mumbai, MBVV, Palghar or Raigad |
| OpenStreetMap (Geofabrik "India – Western Zone" extract, ODbL) | Road network, class, lanes, speed limits, junctions, signals, crossings, flyovers, bus stops, buildings, land use; admin boundaries | current | **Used** (the Overpass servers were overloaded, so the extract replaced them) |
| SRTM 90 m (OpenTopoData API) | Terrain slope per cell | static | **Used** |

**MMR black spots (Highway Police, 2021–23):** the seven MMR police units
list **143** black spots (Mumbai City 30 · Navi Mumbai 30 · Raigad 26 ·
Thane City 21 · Palghar 14 · MBVV 13 · Thane Rural 9). Palghar, Thane Rural
and Raigad also cover land outside MMR, so **115** fall inside the MMR
border. 10 of those 115 have no coordinates in the source and are placed at
their police station (flagged *approximate*: drawn as dim pins, never used
as training labels).

**MMR police units, 2022 (official):** 6,018 crashes and 1,839 deaths across
the seven units above (Mumbai City alone: 1,895 crashes, 371 deaths). The
same caveat about land outside MMR applies.

## 7. MMR — areas

**46 areas** (more than the ~35 first planned, because every BMC ward and
every city body has its own polygon in OpenStreetMap):
- the 24 BMC wards (A … T, with R/N, R/C, R/S etc.)
- 10 urban bodies: Thane, Kalyan-Dombivli, Navi Mumbai, Mira-Bhayandar,
  Vasai-Virar, Bhiwandi-Nizampur, Ulhasnagar, Panvel (corporations),
  Ambernath, Kulgaon-Badlapur (councils)
- 12 "rest of taluka" areas: what is left of each MMR taluka outside the
  city bodies (Thane, Kalyan, Ambernath, Bhiwandi, Vasai, Palghar, Panvel,
  Uran, Karjat, Khalapur, Pen, Alibag)

- **Map shading:** the mean model risk across the area's road cells. The
  black-spot count and deaths (2021–23) appear on the card. Official
  per-ward crash counts don't exist publicly, so wards are **never** shaded
  by invented deaths.
- **Card:** area name, model risk (and the riskiest tenth of its roads, and
  live now), black spots and their deaths, the three deadliest, and its
  **police unit's** official 2022 crashes and deaths (every BMC ward → Mumbai
  City unit; Thane, Kalyan-Dombivli, Bhiwandi, Ulhasnagar, Ambernath,
  Badlapur → Thane City; Navi Mumbai, Panvel, Uran → Navi Mumbai;
  Mira-Bhayandar, Vasai-Virar → MBVV; rest-of-taluka areas → Thane Rural /
  Palghar / Raigad), clearly labelled as unit-level.
- Caveat: a small, dense ward (e.g. C Ward, 1.9 km²) can rank riskiest on
  road layout while having no black spot. The model measures how much a
  ward's roads *resemble* black-spot roads, not what has happened in it.

## 8. "Why crashes happen" panel

An in-app panel (Why tab) on Mumbai's 2018–2023 record. Every number names
its source and page; gaps are listed at the bottom.

1. **The trend:** deaths and fatal crashes, 2018–23 (475 → 374; the 2020
   dip is the lockdown).
2. **Who dies:** deaths by road user 2019–23 (2023: 151 of 374 deaths were
   pedestrians, 179 two- or three-wheeler riders); hit-and-run share of fatal
   crashes (27–44% across 2020–23).
3. **When:** hour of day, weekday vs weekend (1,559 deaths pooled from the
   2019–21 and 2023 tables); fatal crashes by month (2022–23).
4. **Where:** the 115 MMR black spots, deadliest first (click to see on the
   map), Mumbai's deadliest junctions and corridors (2021–23), and the MMR
   police units' 2022 deaths.
5. **Why:** charges filed in crash cases (2023), who hit whom in fatal
   crashes, and deaths recorded as drink-driving (2018–23). Charges are not
   root causes, and the panel says so.
6. **Major crashes:** six cases, each with what happened, contributing
   factors and its sources: Kurla BEST bus (Dec 2024), Worli BMW (Jul 2024),
   Sea Link toll plaza (Nov 2023), Bor Ghat bus (Apr 2023), NH48 Charoti
   (Sep 2022), and an Adoshi-tunnel pile-up at an official black spot (Jul
   2025, shown as "after the data period"). Police findings are preliminary
   where reports say so.
7. **What the model learned:** held-out metrics for all three candidates,
   a lift chart, the junction hold-out, leave-one-unit-out results, feature
   importance, partial-dependence curves and the history of every training
   round.

## 9. Statewide view — major highways (the one v1 addition)

Routes (OSM refs, clipped to Maharashtra):
- Samruddhi Mahamarg (Mumbai–Nagpur)
- Mumbai–Pune Expressway
- NH48: Mumbai–Ahmedabad through Palghar, and Mumbai–Pune–Kolhapur (the old
  Mumbai–Pune highway)
- NH66 Mumbai–Goa
- Mumbai–Nashik–Dhule–Nagpur = NH160 (Thane–Kasara–Nashik) + NH60
  (Nashik–Malegaon–Dhule) + NH53 (Dhule–Nagpur)

Each route shows:
- ~10 km stretches (368 in all) coloured by live risk: the same statewide
  composite as the weather grid, using the grid's weather at the nearest
  grid point (no extra API calls); traffic is not fetched per stretch
- its official black spots (2021–23) within 1 km as dots, with yearly
  crashes and deaths (199 in all)
- the Highways button in the toolbar turns the layer on and off.

## 10. Status (v2) — built and checked 2026-10-21

| Item | Status |
|---|---|
| Docs updated for v2 | Done |
| Commit pending v1 changes, create `mmr` branch | Done |
| Parse black-spot location list → clean CSV, hand-checked | Done (772 of 779 rows parsed; all 143 MMR-unit rows checked against the PDF images) |
| Fetch and transcribe Mumbai Traffic Police tables | Done (2019–23 reports) |
| OSM roads + ward / corporation boundaries for MMR | Done (13,642 road cells, 46 areas) |
| Train + validate MMR hotspot model | Done, several rounds (`TRD.md` §13) |
| Serve the model (`/predict/mmr`), MMR scoring | Done |
| MMR map: surface, black spots, areas, tap-to-score | Done |
| Why-crashes panel | Done |
| Region toggle (MMR default ↔ statewide) | Done |
| Highways layer in the statewide view | Done |

**Known gaps and approximations** (also in `TRD.md` §20): 7 non-MMR black-spot
rows were lost at PDF page breaks (they only affect the highways layer);
20 MMR-unit rows lacked usable coordinates (3 located by name, 17 placed at
their police station and flagged approximate); the MMR
border leaves out the Murbad, Shahapur and Wada parts of MMRDA's region; the
2024 Mumbai report and any Thane / Navi Mumbai time-of-day data are not
available; Open-Meteo's free tier can rate-limit (the app then scores from
road layout and time of day and says so).

## 10b. Status (v3) — built and checked 2026-12-11

| Item | Status |
|---|---|
| Accounts: sign up, log in, log out, session cookie, admin by email | Done |
| Live reports: create, vote, hide, remove, expire | Done |
| "Live user reports (unverified)" score part (only where reports exist) | Done, unit-tested |
| Live push (server-sent events) + 3 s polling fallback | Done |
| Share my trip + crowd speed; admin simulated trip | Done |
| Phone demo link (`npm run share`) | Done |
| Feature guide PDF (`docs/v3-feature-guide.pdf`) | Done |

**Known limits:** reports and trips are kept in server memory as well as
MongoDB, so v3 assumes one API server (fine for the demo and a single Render
instance). Report weights and lifetimes are illustrative, not calibrated.
Phone browsers stop GPS when the page is in the background, so trip sharing
needs the page open. The quick-tunnel link changes each run.

## 11. Future — Pune / rest of Raigad

The region is config-driven (`server/config/regions.js`, `TRD.md` §12), so
adding Pune means adding its border, areas and labels, then retraining. Pune
City, Pimpri-Chinchwad and Pune Rural black spots (~42) are in the same
location-wise list (already in `server/data/blackspots_state.csv`).
