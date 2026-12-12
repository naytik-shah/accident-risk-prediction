# Analysis v2 — what the numbers say, in plain words

Run it again with `ml-service/.venv/bin/python scripts/analysis_v2.py` (add `--skip-cv` to skip the slow part).
It only **reads** the trained model. It never retrains or overwrites it. The scoring is not copied into Python:
`scripts/analysis_v2_engine.mjs` calls the real server code, so these results match the app.

## 1. Is the big model worth it? (highway-only baseline)

`highway_baseline.csv`, `highway_baseline.png`

We tested a very simple model that only knows how much highway a 500 m stretch has (`len_trunk`, `len_motorway`,
`trunk_km`). Both models were scored the same way: whole 5 km blocks of the map are hidden while training, then the
model must rank the hidden roads (spatial cross-validation, same settings as `notebooks/train_mmr_model.py`).

| | ROC-AUC | PR-AUC | Black spots found in the top 10% |
|---|---|---|---|
| Highways only | 0.885 | 0.090 | 72% |
| Full model (50 road features) | 0.957 | 0.188 | 85% |

- **ROC-AUC** is the chance that a real black-spot road is ranked above an ordinary road (0.5 = a coin flip, 1 = perfect).
- **PR-AUC** is stricter about false alarms. Black spots are rare (0.7% of roads), so a score of 0.09 is low and 0.19 is
  about twice as good.
- **Top 10%** is how many of the real black spots sit among the roads the model ranks as the riskiest tenth.

**What it means:** highways alone already get most of the way (a long highway is a strong clue). The full model adds
junctions, bus stops, shops, road width and so on, and roughly doubles the precision. So the extra features earn their
place, but "it is mostly a highway detector" is a fair thing for a reviewer to say, and now we have the number.

## 2. Old colours vs new colours over a year

`colour_split.csv`, `colour_split.png`, `colour_split_by_hour.csv` (one row per sampled hour)

We sampled 1,825 hours of 2025 (5 hours a day, every day: 03, 08, 13, 18 and 21 IST) with real hourly Mumbai weather
from Open-Meteo, and scored all 13,642 road stretches with both systems.

| Share of roads | green | yellow | orange | red |
|---|---|---|---|---|
| Old 0–100 score (whole year) | 45% | 43% | 12% | **0%** |
| New map colour (the road itself) | 85% | 5% | 4% | 6% |
| New live colour (road × time × weather, whole year) | 84% | 5% | 4% | 7% (3–12% by hour) |

- The **old score never produced a red road**, in any hour of the year. Its top value was in the 50s, because it
  averaged a risky road with calm weather and time, so most things drifted to the middle. Nearly half the map was
  yellow or orange, which says little.
- The **new map colour** is what the card says it is: the road compared with an average road. Red is the riskiest 6%.
- **Monsoon vs the rest of the year makes almost no difference** to the split. Light rain is ×1.3 and heavy rain is
  capped at ×2.0, and time of day moves things more (a quiet 03:00 is ×0.5, the busiest hours ×1.7). That is partly the
  research (the studies say rain adds a little, not a lot), and partly that rain hours are a small share of all hours.
  Only 12 of the 1,825 sampled hours were heavy rain.

## 3. What if a multiplier is 50% too high or too low? (sensitivity)

`sensitivity.csv`, `sensitivity.png`

For each of the four multipliers we changed its effect by ±50% (a ×1.6 became ×1.3 or ×1.9) and compared the live
colours with the baseline.

| Multiplier | Rank agreement (all road-hours) | Roads that change colour |
|---|---|---|
| time of day and month | 0.994 | about 2% |
| weather | 0.998 | about 1% |
| traffic | 0.998 | about 0.6% |
| reports | 1.000 | 0.02% |

- **Rank agreement** (Spearman) is 1.0 when the order of the roads is unchanged. Everything is above 0.99.
- **Within one hour, time and weather never change the road order at all** (they multiply every road the same way).
  They only move roads across colour lines. Only traffic and reports differ from road to road.
- **Important:** we have no traffic or report history. The traffic and report rows use a **what-if** that we made up
  (80% of road-hours free-flowing, 12% slow, 6% heavy, 2% stop-and-go; an accident report on 0.5% of roads). Treat them
  as "how much *could* this matter", not as measurements.

**What it means:** the colours are not fragile. The ±50% error we are least sure about (the weather and traffic values
are the weakest in the research) moves about 1% of roads one colour band.

## Limits

- One weather point (central Mumbai) is used for the whole region, so places with different rain on the same hour are
  not captured.
- The Open-Meteo archive has no visibility, so fog was taken from its fog weather codes. Fog is rare, so this matters little.
- Hours sampled are five per day, not all 24.
- The multipliers come from mostly Western studies (`TRD.md` §14.0). This analysis shows the colours are not sensitive
  to them, not that they are right for Mumbai.

## 4. Before / after screenshots and the traffic spot-check

- `screenshots/before-legacy-*.png` (run with `CALIBRATION=legacy`) and `screenshots/after-new-*.png` (the default):
  the whole region and the Majiwada card, taken at the same minute (03:00 IST, a quiet hour).
- `node scripts/traffic_spotcheck.mjs` logs our traffic slowdown for the roads in `spotcheck_roads.csv` into
  `traffic_spotcheck_log.csv`, one row per road per run, with the time. **The 10 roads in the CSV are placeholders**
  (marked in their names): replace them with your own, run it at the same moment you take a Google Maps screenshot,
  and write what Google showed in the last column.
- First test run: the exact-segment calls returned a free-flow speed of only 19–24 km/h on most placeholder spots (a
  3 am reading for highway-like roads), so it may be matching a nearby service road. Pick coordinates on the road
  itself and check the speeds look right before comparing.
