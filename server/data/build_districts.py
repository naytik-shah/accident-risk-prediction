"""Build server/data/districts.geo.json — Maharashtra districts with crash history.

Sources (raw tables in ./raw, transcribed from the official PDFs; totals verified):
  - mh_crashes_2022.csv       Maharashtra Road Crash Report 2022, Highway Police,
                              annexure "Crashes Report - 2022" (45 police units)
  - mh_blackspots_2021_23.csv Maharashtra Black Spot 2021-2023, Highway Police
  - mh_population_2011.csv    Census of India 2011 (Thane/Palghar split of 2014)
  - boundaries                geoBoundaries IND ADM2 (ODbL), simplified

Police units are merged into revenue districts. Approximations (stated in the UI):
  - Navi Mumbai commissionerate -> Thane (it also covers Panvel in Raigad)
  - Mira-Bhayander-Vasai-Virar  -> Palghar (Mira-Bhayander itself is in Thane)
  - Mumbai City + Mumbai Suburban are one police unit -> one "Mumbai" district

Usage: python server/data/build_districts.py <path to geoBoundaries IND ADM2 geojson>
"""
import csv
import json
import sys
from pathlib import Path

HERE = Path(__file__).parent
RAW = HERE / "raw"

CRASH_UNITS = {
    "Akola": ["AKOLA"], "Amravati": ["AMARAVATI (R)", "AMARAVATI CITY"], "Buldhana": ["BULDHANA"],
    "Yavatmal": ["YAVATMAL"], "Washim": ["WASHIM"],
    "Chhatrapati Sambhajinagar": ["AURANGABAD (R)", "AURANGABAD CITY"], "Jalna": ["JALNA"], "Beed": ["BEED"],
    "Dharashiv": ["OSMANABAD"], "Nanded": ["NANDED"], "Latur": ["LATUR"], "Parbhani": ["PARBHANI"],
    "Hingoli": ["HINGOLI"], "Kolhapur": ["KOLHAPUR"], "Pune": ["PUNE (R)", "PUNE CITY", "PIMPRI CHINCHWAD CITY"],
    "Sangli": ["SANGLI"], "Satara": ["SATARA"], "Solapur": ["SOLAPUR (R)", "SOLAPUR CITY"], "Bhandara": ["BHANDARA"],
    "Chandrapur": ["CHANDRAPUR"], "Gadchiroli": ["GADCHIROLI"], "Gondia": ["GONDIA"],
    "Nagpur": ["NAGPUR (R)", "NAGPUR CITY"], "Wardha": ["WARDHA"], "Ahmednagar": ["AHMEDNAGAR"], "Dhule": ["DHULE"],
    "Jalgaon": ["JALGAON"], "Nashik": ["NASHIK (R)", "NASHIK CITY"], "Nandurbar": ["NANDURBAR"], "Raigad": ["RAIGAD"],
    "Ratnagiri": ["RATNAGIRI"], "Sindhudurg": ["SINDHUDURG"], "Thane": ["THANE (R)", "THANE CITY", "NAVI MUMBAI"],
    "Palghar": ["PALGHAR", "MIRA-BHAYANDER - VASAI-VIRAR"], "Mumbai": ["MUMBAI CITY"],
}
BLACKSPOT_UNITS = {
    "Akola": ["AKOLA"], "Amravati": ["AMRAVATI RURAL", "AMRAVATI CITY"], "Buldhana": ["BULDHANA"],
    "Yavatmal": ["YAVATMAL"], "Washim": ["WASHIM"],
    "Chhatrapati Sambhajinagar": ["CH. SAMBHAJINAGAR RURAL", "CH. SAMBHAJINAGAR CITY"], "Jalna": ["JALNA"],
    "Beed": ["BEED"], "Dharashiv": ["DHARASHIV"], "Nanded": ["NANDED"], "Latur": ["LATUR"], "Parbhani": ["PARBHANI"],
    "Hingoli": ["HINGOLI"], "Kolhapur": ["KOLHAPUR"], "Pune": ["PUNE RURAL", "PUNE CITY", "PIMPARI-CHICHWAD"],
    "Sangli": ["SANGLI"], "Satara": ["SATARA"], "Solapur": ["SOLAPUR RURAL", "SOLAPUR CITY"], "Bhandara": ["BHANDARA"],
    "Chandrapur": ["CHANDRAPUR"], "Gadchiroli": ["GADCHIROLI"], "Gondia": ["GONDIA"],
    "Nagpur": ["NAGPUR RURAL", "NAGPUR CITY"], "Wardha": ["WARDHA"], "Ahmednagar": ["AHMEDNAGAR"], "Dhule": ["DHULE"],
    "Jalgaon": ["JALGAON"], "Nashik": ["NASHIK RURAL", "NASHIK CITY"], "Nandurbar": ["NANDURBAR"], "Raigad": ["RAIGAD"],
    "Ratnagiri": ["RATNAGIRI"], "Sindhudurg": ["SINDHUDURG"], "Thane": ["THANE RURAL", "THANE CITY", "NAVI MUMBAI"],
    "Palghar": ["PALGHAR", "M-B-V-V"], "Mumbai": ["MUMBAI CITY"],
}
# geoBoundaries shapeName -> our district name
GEO_NAMES = {
    "Ahmadnagar": "Ahmednagar", "Aurangabad": "Chhatrapati Sambhajinagar", "Bid": "Beed", "Buldana": "Buldhana",
    "Gondiya": "Gondia", "Osmanabad": "Dharashiv", "Raigarh": "Raigad", "Mumbai": "Mumbai", "Mumbai Suburban": "Mumbai",
}
POP_NAMES = {"Mumbai City": "Mumbai", "Mumbai Suburban": "Mumbai"}
MH = set(CRASH_UNITS)


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = (dx * dx + dy * dy) ** 0.5
    dmax, idx = 0, 0
    for k in range(1, len(pts) - 1):
        x, y = pts[k]
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / n if n else ((x - x1) ** 2 + (y - y1) ** 2) ** 0.5
        if d > dmax:
            dmax, idx = d, k
    if dmax > eps:
        return rdp(pts[: idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]


def simplify_ring(ring, eps=0.004):
    m = len(ring) // 2
    out = rdp(ring[: m + 1], eps)[:-1] + rdp(ring[m:], eps)
    return [[round(x, 4), round(y, 4)] for x, y in out]


def main(adm2_path):
    crashes = {r["unit"]: r for r in csv.DictReader(open(RAW / "mh_crashes_2022.csv"))}
    spots = {r["unit"]: int(r["total"]) for r in csv.DictReader(open(RAW / "mh_blackspots_2021_23.csv"))}
    pop = {}
    for r in csv.DictReader(open(RAW / "mh_population_2011.csv")):
        name = POP_NAMES.get(r["district"], r["district"])
        pop[name] = pop.get(name, 0) + int(r["population"])

    assert sum(int(r["crashes"]) for r in crashes.values()) == 33383
    assert sum(int(r["deaths"]) for r in crashes.values()) == 15224
    assert sum(spots.values()) == 779
    used = [u for us in CRASH_UNITS.values() for u in us]
    assert sorted(used) == sorted(crashes), "every police unit mapped exactly once"
    assert sorted(u for us in BLACKSPOT_UNITS.values() for u in us) == sorted(spots)

    stats = {}
    for d, units in CRASH_UNITS.items():
        rows = [crashes[u] for u in units]
        s = {k: sum(int(r[k]) for r in rows) for k in ("crashes", "deaths", "grievous_injured", "minor_injured")}
        s["blackspots"] = sum(spots[u] for u in BLACKSPOT_UNITS[d])
        s["population2011"] = pop[d]
        s["deathsPerLakh"] = round(s["deaths"] / pop[d] * 1e5, 1)
        s["policeUnits"] = units
        stats[d] = s
    ranked = sorted(stats, key=lambda d: -stats[d]["deathsPerLakh"])
    for i, d in enumerate(ranked):
        stats[d]["rank"] = i + 1

    geo = json.load(open(adm2_path, encoding="utf-8"))
    polys = {}
    for f in geo["features"]:
        name = GEO_NAMES.get(f["properties"]["shapeName"], f["properties"]["shapeName"])
        if name not in MH:
            continue
        g = f["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for p in parts:
            if len(p[0]) >= 8:
                polys.setdefault(name, []).append([simplify_ring(p[0])])
    missing = MH - set(polys)
    assert not missing, f"no boundary for {missing}"

    features = [
        {"type": "Feature", "properties": {"name": d, **stats[d]}, "geometry": {"type": "MultiPolygon", "coordinates": polys[d]}}
        for d in sorted(stats)
    ]
    out = {
        "type": "FeatureCollection",
        "meta": {
            "crashYear": 2022,
            "crashSource": "Maharashtra Road Crash Report 2022, Highway Traffic Police, Maharashtra",
            "blackspotSource": "Maharashtra Black Spot 2021-2023, Highway Traffic Police, Maharashtra",
            "populationSource": "Census of India 2011",
            "boundarySource": "geoBoundaries IND ADM2 (ODbL 1.0), simplified",
            "notes": "Police units merged into districts; Navi Mumbai -> Thane, Mira-Bhayander-Vasai-Virar -> Palghar.",
        },
        "features": features,
    }
    (HERE / "districts.geo.json").write_text(json.dumps(out, separators=(",", ":")))
    for d in ranked:
        s = stats[d]
        print(f"{s['rank']:>2} {d:28} {s['deathsPerLakh']:>5}/lakh  deaths {s['deaths']:>5}  blackspots {s['blackspots']:>3}")


if __name__ == "__main__":
    main(sys.argv[1])
