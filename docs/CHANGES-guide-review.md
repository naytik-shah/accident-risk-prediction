# Changes after the guide review

Branch `toolbar-menu`. One commit per item, nothing pushed. Weights of the MMR score and the 30 / 50 / 70 bands are unchanged.
Tests: `npm --prefix server test` (32 pass). Screenshots (desktop and phone) are in `checkpoints/checkpoint-3-guide-fixes/`; that folder is git-ignored, so it is on disk only.

## 1. Live reports
- **What changed:** heavy traffic lasts 15 min. A "still there" vote sets the end time to the latest vote + the report's lifetime (no maximum); with no votes it is the creation time + lifetime. Same-type reports within 200 m become one incident: it uses the strongest report's points, trust goes up by 0.1 per extra person (cap 1.0), and the card says "Reported by N people". Freshness falls to 0 at the end time. Heavy traffic now feeds the traffic part, not the reports part.
- **Why:** many people reporting the same jam must not add up to a bigger score, and an old report must not live forever.
- **Where:** `server/services/reports.js` (`expiryFor`, `incidentsOf`, `incidentPoints`, `trafficEvidence`, `freshness`), `server/routes/live.js` (vote route), `client/src/components/ReportCard.jsx`. TRD sections 22 and 23 updated.
- **Viva:** "Ten people reporting the same jam count as one jam, but we trust it more, and it disappears 15 minutes after the last person says it is still there."

## 2. Live traffic on the whole map
- **What changed:** every 15 min the server downloads TomTom traffic tiles for the whole MMR (35 tiles at zoom 11), decodes them, and gives each road cell its slowdown `s = (free-flow - current) / free-flow`. Tapping a road still makes the exact TomTom call, and it wins when it answers. If TomTom fails, traffic is `null`, never 0. The confidence value is stored in the data only; the UI has no "estimated" label.
- **Free limits:** TomTom's free plan is **200,000 tile requests and 20,000 Flow Segment calls per month**. Our load: 35 tiles x 96 refreshes a day = **3,360 tile requests a day (about 101,000 a month)**. Segment calls happen only when someone taps (capped at 18,000 a month). A counter saved in `server/.cache/tomtom-quota.json` stops us at 190,000 tiles and 18,000 segment calls.
- **Why:** before, traffic showed only where a person tapped.
- **Where:** `server/services/tiletraffic.js` (`tilesToFetch`, `decodeTile`, `assignToCells`, `trafficAtCell`, `refreshTileTraffic`), `server/services/tomtomQuota.js` (`takeQuota`), `server/services/scoring.js` (`slowdownHazard`), `server/services/mmr/score.js` and `engine.js` (traffic order: exact call, then tiles, then reports). TRD section 19 and CLAUDE.md updated.
- **Viva:** "Every 15 minutes we download one picture of traffic for the whole region, read how slow each road is, and stay well inside TomTom's free monthly limit."

## 3. Black spots
- **What changed:** one neutral dark-grey diamond with a white "!" on both maps (never a risk colour). Toggle "History: black spots 2021-23" in the ... menu: off in Live, on in Areas and Why. Spots cluster when zoomed out. The legend has one row per kind of thing (what it is, where it comes from, how old).
- **Why:** black spots are history, not live risk, so they must not look like a risk level.
- **Where:** `client/src/components/BlackSpotLayer.jsx`, `Legend.jsx` (`LEGEND_ROWS`), `Toolbar.jsx`, `MmrMap.jsx`, `RiskMap.jsx`, `MmrApp.jsx`, `StateApp.jsx`, `index.css` (`.bs-pin`).
- **Viva:** "A grey diamond means a place that was dangerous in the past; the colours are only for risk right now."

## 4. Zoom
- **What changed:** + and - buttons at the bottom right, keys + and -, and a finer mouse wheel (`wheelPxPerZoomLevel` 60).
- **Why:** the map had no visible zoom control.
- **Where:** `client/src/components/ZoomButtons.jsx`, used in `MmrMap.jsx` and `RiskMap.jsx`.
- **Viva:** "You can zoom with buttons, the keyboard or the wheel."

## 5. Score breakdown
- **What changed:** a real 0 reads "0 - dry, clear, good visibility" (or the matching text for each part); a part we could not check is grey "not checked"; every bar shows the points it adds ("92 of 100 - adds 36.7 pts").
- **Why:** 0 and "unknown" must look different.
- **Where:** `client/src/components/DetailDrawer.jsx`, `client/src/lib/risk.js` (`ZERO_TEXT`).
- **Viva:** "Zero means we looked and it is safe. Grey means we could not look."

## 6. Statewide view (now "Overview")
- **What changed:** the old Kaggle model has weight 0 and shows as "baseline model, not used in the score". Its 20% is shared over the other four parts in the same proportions: weather 37.5, road 25, traffic 18.75, district history 18.75. Highway stretches and the statewide grid use traffic `null` instead of "free flowing"; highway stretches inside the MMR use the tile slowdown. The view is labelled "Overview".
- **Why:** the model's cross-validated accuracy was 0.33, which is chance, so it must not move the score.
- **Where:** `server/services/scoring.js` (`WEIGHTS`, `composite`), `server/services/highways.js` (`segmentTraffic`), `server/services/grid.js`, `client/src/lib/risk.js` (`PARTS`), `client/src/StateApp.jsx` (`STATE_VIEWS`), `DetailDrawer.jsx`. TRD section 4, README, CLAUDE.md updated.
- **Viva:** "The old model is no better than guessing, so we show it but give it no vote."

## 7. "Why" panel
- **What changed:** headings and "In short:" lines match the PDF (Road deaths each year, Who dies on the road, When crashes happen, Where crashes happen, Why crashes happen, Six major crashes and what caused them, What our model learned, What this data cannot tell us). The model section leads with 85% (riskiest 10% of roads finds 85% of black spots, tested on areas it never trained on) and has the plain test-results table. Added "Download the full analysis (PDF)"; the PDF is `client/public/why-crashes-happen-mmr.pdf`.
- **Why:** the panel and the report said different things in different words.
- **Where:** `client/src/components/InsightsPanel.jsx` (`Section`, `Model`, header), `Icon.jsx` (download icon).
- **Viva:** "The panel tells the same story as the report, in the same words, and you can download the report."

## 8. Plain-language pass
- **What changed:** cards, score reasons, legend, report form, sign-in, account, errors and empty states rewritten in short sentences with no jargon (hotspot model, free-flow, P(fatal), unverified, per lakh with no explanation). Also fixed an old line that said traffic reports last an hour.
- **Why:** a newcomer should understand every screen in one read.
- **Where:** `server/services/scoring.js`, `server/services/mmr/score.js` (reason text); `client/src`: `MmrApp.jsx`, `MmrRail.jsx`, `Rail.jsx`, `Legend.jsx`, `Popover.jsx`, `DetailDrawer.jsx`, `ReportCard.jsx`, `ReportSheet.jsx`, `AuthDialog.jsx`, `AreaCard.jsx`, `HighwayCard.jsx`, `DistrictCard.jsx`, `lib/risk.js`, `hooks/useTrip.js`.
- **Viva:** "We rewrote every sentence so someone who has never seen the app knows what they are looking at and why."

The 22 most important strings, before and after:

| # | Where | Before | After |
|---|---|---|---|
| 1 | Report form, footer | Everyone sees reports as unverified. They fade out on their own (an hour for traffic, up to a day for potholes)… | Nobody checks reports before they appear, so the map marks them not checked. They disappear on their own: heavy traffic after 15 minutes, a pothole after a day. |
| 2 | Report card, tag | Unverified report | Not checked |
| 3 | Report card, chip | GPS-verified / Placed on map | Sent from the spot / Placed on the map |
| 4 | Report card, text | …not checked by the police. Trust 60%; it fades out in… | An app user sent this. Nobody has checked it. How far we trust it: 60%. It disappears in… |
| 5 | Score breakdown part | Live user reports (unverified) | Reports from app users (not checked) |
| 6 | Score breakdown part | Road layout (hotspot model) | Road layout (learned from black spots) |
| 7 | Score breakdown part | District history | Past crashes in this district |
| 8 | Card reason, road layout | Hotspot model: riskier than 62% of MMR road stretches | This road layout is riskier than 62% of road stretches in the region |
| 9 | Card reason, time | 1.20× an average hour for road deaths in Mumbai | 1.2 times the usual number of road deaths for this hour in Mumbai |
| 10 | Card reason, traffic | 18 km/h vs 40 free-flow (55% slower) | 18 km/h now, 40 km/h on a clear road (55% slower) |
| 11 | Card reason, severity model | ML severity model · P(fatal) 12% | Severity model (baseline) · chance of a fatal crash 12% |
| 12 | Card reason, district | Thane district: 14 deaths per lakh | Thane district: 14 road deaths per 1 lakh people |
| 13 | Error banner | Backend unreachable — … | We can't reach the server right now. Try again in a minute. |
| 14 | Error banner | Model service offline | The risk model is switched off right now, so some scores may be missing. |
| 15 | Error banner | Live weather unavailable. Scores use road layout and time of day only. | Live weather is not available, so scores use only the road layout and the time of day. |
| 16 | Location errors | Location permission was denied. | You did not allow location access. |
| 17 | Toast after a vote | Thanks, confirmed · 2 confirmed | Thanks. Marked as still there (2 people say so) |
| 18 | Sign-in dialog | Viewing the map never needs an account — it's only for sending live reports, confirming them and sharing a trip. | You do not need an account to look at the map. You need one only to send a report, confirm a report, or share your trip. |
| 19 | Rail hint | Tap any road in the region to score it live — the hotspot model, weather, traffic and time. | Tap any road to see its risk right now. It uses the road layout, weather, traffic and the time of day. |
| 20 | Area card footnote | …areas are shaded by the model, not by deaths. | Nobody publishes death counts for each area, so the colour shows how risky the road layout is, not deaths. |
| 21 | Legend title | Road deaths per lakh | Road deaths per 1 lakh people |
| 22 | Score breakdown (statewide) | Severity model (v1) | Old severity model: baseline model, not used in the score |

## 9. Trip-sharing consent
- **What changed:** before sharing starts the sheet says: "Your phone's location is used to measure road speeds. It is deleted after 30 minutes and never shown with your name."
- **Why:** people should know what happens to their location before they agree.
- **Where:** `client/src/components/AccountSheet.jsx`.
- **Viva:** "We tell you in one sentence what we do with your location before we ask you to start."

## 10. Tests
- **What changed:** new `server/test/scoring.test.js`: `composite()` null vs 0, weights add up and the old model has weight 0, no counting part gives null, band edges, `trafficHazard`, `weatherHazard`, `timeHazard` bounds. Report expiry, restart and merge rules are in `reports.test.js`; tile decoding and cell assignment are in `tiletraffic.test.js`.
- **Note on band edges:** the app rounds a score to a whole number before choosing the band, so 29.5 counts as Moderate, 49.9 as High and 69.9 as Severe (they are shown as 30, 50, 70). The tests lock this in.
- **Note on time bounds:** the lowest raw time value is 12.7, which rounds to 13; the highest rounds to at most 55.
- **Viva:** "The rules that decide a score have tests, so a change that breaks them fails straight away."

## 11. Screenshots
Desktop (1440 x 900) and phone (390 x 844): live map, Areas with black spots, Why panel, Overview, score breakdown. Folder: `checkpoints/checkpoint-3-guide-fixes/` (git-ignored).

## Things to know
- **Tile accuracy:** tile traffic is coarse. In one spot check a tile said 40% slower where the exact call said 9%. Tiles cover 43.5% of MMR road cells (5,931 of 13,642); other cells have no traffic (null).
- **Tiles carry no confidence value** (only the exact call does), so none is stored for tiles.
- **Where data lives:** live traffic is kept in memory and cached in `server/.cache/` (git-ignored), not written into `cells.json`.
- **Heavy-traffic reports** count only where TomTom has no data.
- **Votes and removal** act on an incident's oldest report.
- **New packages:** `pbf` and `@mapbox/vector-tile` (server). Black-spot clustering is written in the project, so no `leaflet.markercluster`.
- `~/.claude/design-references.md` does not exist on this machine, so it could not be followed.
