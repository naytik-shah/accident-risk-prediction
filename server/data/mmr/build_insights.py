"""Build insights.json for the "Why crashes happen" panel (PRD §8, TRD §17) and the score's
time-of-day / season factors (TRD §14).

Clean tables are parsed straight from the report PDFs (raw/reports/, see insights_src.json for
where each came from); chart values were read by hand into insights_src.json. Every printed total
we can check against is asserted. Run after build_cells.py (it summarises blackspots_mmr.csv).

Usage: python build_insights.py
"""
import csv
import json
import re
import time
from collections import Counter, defaultdict
from pathlib import Path

import pdfplumber
import requests

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "MumbaiRegionRiskMap/2.0 (college project; data build)"}
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
MMR_UNITS = {"MUMBAI CITY": "Mumbai Police", "THANE CITY": "Thane City Police", "NAVI MUMBAI": "Navi Mumbai Police",
             "MIRA-BHAYANDAR - VASAI-VIRAR": "Mira-Bhayandar Vasai-Virar Police", "THANE (R)": "Thane Rural Police",
             "PALGHAR": "Palghar Police", "RAIGAD": "Raigad Police"}


def table_on(pdf, page, first_cell):
    for t in pdfplumber.open(pdf).pages[page - 1].extract_tables():
        if t and t[0] and (t[0][0] or "").strip().startswith(first_cell):
            return t
    raise AssertionError(f"no table starting '{first_cell}' on {pdf} p{page}")


def num(s):
    return int(re.sub(r"\D", "", s or "") or 0)


def hour_of(label):
    """'0100-0200' / '01:00-01:59' → 1 ; '2400-0100' / '24:00-24:59' → 0."""
    return int(re.match(r"(\d\d)", label).group(1)) % 24


def hour_day_table(pdf, page):
    t = table_on(pdf, page, "Time")
    grid = [[0] * 7 for _ in range(24)]
    total = None
    for row in t[1:]:
        if (row[0] or "").startswith("Total"):
            total = num(row[8])
            continue
        h = hour_of(row[0])
        vals = [num(v) for v in row[1:8]]
        assert sum(vals) == num(row[8]), f"{pdf} p{page} {row[0]}: row sum {sum(vals)} != {row[8]}"
        grid[h] = vals
    assert sum(map(sum, grid)) == total, f"{pdf} p{page}: table sum != printed total {total}"
    return grid, total


def smooth_circular(v, k=1):
    n = len(v)
    return [sum(v[(i + d) % n] for d in range(-k, k + 1)) / (2 * k + 1) for i in range(n)]


def locate(cs, spots):
    loc = cs.pop("locate")
    if "blackspot" in loc:
        s = spots[loc["blackspot"]]
        cs.update(lat=float(s["lat"]), lng=float(s["lng"]), locatedBy=f"black spot {loc['blackspot']}")
        return
    r = requests.get("https://nominatim.openstreetmap.org/search", headers=UA, timeout=20,
                     params={"q": loc["query"], "format": "jsonv2", "limit": 1, "countrycodes": "in"})
    time.sleep(1.1)
    hit = (r.json() or [None])[0] if r.ok else None
    if hit:
        cs.update(lat=round(float(hit["lat"]), 5), lng=round(float(hit["lon"]), 5), locatedBy="OpenStreetMap Nominatim")
    else:
        cs.update(lat=None, lng=None, locatedBy="not located")


def main():
    src = json.loads((HERE / "insights_src.json").read_text(encoding="utf-8"))
    S = src["sources"]
    rep = lambda k: HERE / S[k]["file"]  # noqa: E731

    # ---- trend & road users: checks ----
    tr = src["trend"]
    for label, v in tr["checks"].items():
        y = int(label[:4])
        assert tr["deaths"][tr["years"].index(y)] == v, label
    ru = src["roadUsers"]
    for i, y in enumerate(ru["years"]):
        s = sum(v[i] for v in ru["series"].values())
        d = tr["deaths"][tr["years"].index(y)]
        assert d - 4 <= s <= d, f"road users {y}: {s} vs deaths {d}"

    # ---- months ----
    for y, m in src["months"]["series"].items():
        assert sum(m["values"]) == m["total"] == tr["fatalCrashes"][tr["years"].index(int(y))], f"months {y}"

    # ---- hour x day (deaths) ----
    g1921, t1921 = hour_day_table(rep("mtp2021"), 37)  # Road Crash Deaths by Time and Day of Week 2019-2021
    g23, t23 = hour_day_table(rep("mtp2023"), 26)      # Road Crash Deaths by Time and Day of Week, 2023
    assert t23 == 374
    pooled = [[a + b for a, b in zip(r1, r2)] for r1, r2 in zip(g1921, g23)]
    hours = [sum(r) for r in pooled]
    weekday = [sum(r[:5]) for r in pooled]
    weekend = [sum(r[5:]) for r in pooled]
    total = sum(hours)

    # ---- score factors (TRD §14): relative risk, 1 = average ----
    def rel(v, days):
        s = smooth_circular(v)
        mean = sum(s) / len(s)
        return [round(x / mean, 3) for x in s]
    month_counts = [sum(src["months"]["series"][y]["values"][i] for y in src["months"]["useForScore"]) for i in range(12)]
    m_mean = sum(month_counts) / 12
    factors = {
        "hourRelWeekday": rel(weekday, 5), "hourRelWeekend": rel(weekend, 2),
        "hourRel": rel(hours, 7), "monthRel": [round(c / m_mean, 3) for c in month_counts],
        "formula": "time = clamp((0.7*hourRel + 0.3*monthRel - 0.5) / 1.5) * 100",
        "method": (f"Hour: Mumbai road deaths by hour, 2019-2021 and 2023 pooled (n={total}), "
                   "weekday and weekend separately, 3-hour circular moving average, divided by the mean. "
                   "Month: Mumbai fatal crashes 2022-2023 (n=" + str(sum(month_counts)) + ") divided by the "
                   "monthly mean; 2021 left out (COVID lockdown in April-May)."),
    }

    # ---- tables parsed from the 2023 report ----
    jt = table_on(rep("mtp2023"), 32, "Rank")
    junctions = [{"rank": num(r[0]), "name": re.sub(r"\s+", " ", r[1]).strip(), "fatalSeriousCrashes": num(r[2]),
                  "deaths": num(r[3])} for r in jt[1:] if r[0]]
    ct = table_on(rep("mtp2023"), 33, "Rank")
    corridors = []
    for r in ct[1:]:
        name = re.sub(r"\s+", " ", r[1].replace("�", "-")).strip()
        km = float(re.search(r"\(([\d.]+)\s*km\)", name).group(1))
        corridors.append({"rank": num(r[0]), "name": re.sub(r"\s*\([\d.]+\s*km\)", "", name), "km": km,
                          "deathsPerKm": num(r[2]), "injuriesPerKm": num(r[3]), "perKm": num(r[4]), "deaths": num(r[5]), "seriousInjuries": num(r[6]), "total": num(r[7])})
        assert corridors[-1]["deaths"] + corridors[-1]["seriousInjuries"] == corridors[-1]["total"], name
    ht = table_on(rep("mtp2023"), 37, "Rank")
    ped_hr = [{"rank": num(r[0]), "name": re.sub(r"\s+", " ", r[1]).strip(), "deaths": num(r[2])} for r in ht[1:] if r[0]]
    vt = table_on(rep("mtp2023"), 24, "Victim")
    cols = [re.sub(r"\s+", " ", c or "").strip() for c in vt[0][1:-1]]
    impacting = {}
    for r in vt[1:]:
        if r[0] and r[0] != "Total":
            vals = [num(v) for v in r[1:-1]]
            assert sum(vals) == num(r[-1]), r[0]
            impacting[re.sub(r"\s+", " ", r[0])] = dict(zip(cols, vals))
    total_row = next(r for r in vt if r[0] == "Total")
    assert num(total_row[-1]) == 374

    # ---- MMR black spots (Highway Police 2021-23) ----
    spots = {r["id"]: r for r in csv.DictReader(open(HERE.parent / "blackspots_state.csv", encoding="utf-8"))}
    mmr = list(csv.DictReader(open(HERE / "blackspots_mmr.csv", encoding="utf-8")))
    by_type = Counter(r["road_type"] for r in mmr)
    deaths_by_type = defaultdict(int)
    for r in mmr:
        deaths_by_type[r["road_type"]] += int(r["deaths_total"] or 0)
    top = sorted(mmr, key=lambda r: -int(r["deaths_total"] or 0))[:12]
    bs_summary = {
        "count": len(mmr), "approximate": sum(int(r["approx"]) for r in mmr),
        "crashes": sum(int(r["crashes_total"] or 0) for r in mmr), "deaths": sum(int(r["deaths_total"] or 0) for r in mmr),
        "byRoadType": {k: {"spots": by_type[k], "deaths": deaths_by_type[k]} for k in ("NH", "SH", "OR", "MDR", "EW") if by_type[k]},
        "top": [{"id": r["id"], "place": r["place"], "road": r["road"], "unit": r["unit"], "crashes": int(r["crashes_total"] or 0),
                 "deaths": int(r["deaths_total"] or 0), "lat": float(r["snap_lat"]), "lng": float(r["snap_lng"])} for r in top],
        "note": "Thane City printed totals for 2021-22 only, so its 2023 figures are left out.",
    }

    # ---- MMR police units, 2022 (Highway Police) ----
    units = []
    for r in csv.DictReader(open(HERE.parent / "raw" / "mh_crashes_2022.csv", encoding="utf-8")):
        if r["unit"] in MMR_UNITS:
            units.append({"unit": MMR_UNITS[r["unit"]], "crashes": int(r["crashes"]), "deaths": int(r["deaths"]),
                          "grievous": int(r["grievous_injured"]), "minor": int(r["minor_injured"])})
    units.sort(key=lambda u: -u["deaths"])

    # ---- case studies ----
    cases = src["caseStudies"]
    for cs in cases:
        locate(cs, spots)
        print(f"  case {cs['id']}: {cs.get('lat')}, {cs.get('lng')} ({cs['locatedBy']})")

    out = {
        "built": time.strftime("%Y-%m-%d"),
        "sources": S | {"hp_blackspots": S["hp_blackspots"], "hp_crash2022": S["hp_crash2022"]},
        "trend": tr,
        "roadUsers": ru,
        "hitAndRun": src["hitAndRun"],
        "when": {
            "hours": hours, "weekday": weekday, "weekend": weekend, "n": total,
            "source": [{"source": "mtp2021", "page": 37, "table": "Road Crash Deaths by Time and Day of Week 2019-2021"},
                       {"source": "mtp2023", "page": 26, "table": "Road Crash Deaths by Time and Day of Week, 2023"}],
            "byDay": [sum(r[d] for r in pooled) for d in range(7)], "days": DAYS,
            "months": src["months"], "monthLabels": MONTHS,
        },
        "where": {
            "junctions": {"rows": junctions, "source": "mtp2023", "page": 32, "period": "2021-2023",
                          "note": "Fatal and serious crashes and deaths within 250 m of each junction."},
            "corridors": {"rows": corridors, "source": "mtp2023", "page": 33, "period": "2021-2023"},
            "pedestrianHitAndRun": {"rows": ped_hr, "source": "mtp2023", "page": 37, "period": "2021-2023"},
            "blackspots": bs_summary | {"source": "hp_blackspots", "period": "2021-2023"},
            "policeUnits": {"rows": units, "source": "hp_crash2022", "year": 2022,
                            "note": "Whole police units; Palghar, Thane Rural and Raigad also cover land outside MMR."},
        },
        "why": {
            "violations": src["violations"], "drinkDriving": src["drinkDriving"],
            "impactingVehicles": {"rows": impacting, "source": "mtp2023", "page": 24, "year": 2023,
                                  "note": "Who hit whom in fatal crashes, Mumbai 2023 (LV = cars, jeeps, vans, taxis; "
                                          "HV = heavy articulated vehicles; MHV = tempos, tractors, trucks)."},
        },
        "caseStudies": cases,
        "gaps": src["gaps"],
        "scoreFactors": factors,
    }
    (HERE / "insights.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    peak = max(range(24), key=lambda h: hours[h])
    low = min(range(24), key=lambda h: hours[h])
    print(f"hours: n={total}, peak {peak}:00 ({hours[peak]}), lowest {low}:00 ({hours[low]})")
    print(f"monthRel: {factors['monthRel']}")
    print(f"black spots: {bs_summary['count']} in MMR, {bs_summary['deaths']} deaths; by type {dict(by_type)}")
    print(f"wrote insights.json ({(HERE / 'insights.json').stat().st_size / 1e3:.0f} kB)")


if __name__ == "__main__":
    main()
