"""Parse the Highway Police "Black Spot 2021-2023" location-wise PDF into a CSV.

Source: Highway Traffic Police, Maharashtra — "Blacksopt-2021-23- Location wise report"
(https://highwaypolice.maharashtra.gov.in/info-blackspot-page/), saved untouched in
raw/blackspots/blackspot_2021_23_location_wise.pdf.

The PDF is one big table split by police unit (11 city units, then 34 rural units)
and by road type (NH, SH, OR, MDR, EW). pdfplumber reads most rows cleanly; the
known problems are fixed by hand in blackspots_fixes.json after checking the page
images (TRD §12):
  - a row split across a page break loses its numbers (Mumbai City #13),
  - some source coordinates are impossible (e.g. MBVV rows placed in Delhi),
  - "Mile Stone Not Available" text overlaps the first number cell.

Checks: every unit/road-type count equals the district-wise list
(server/data/raw/mh_blackspots_2021_23.csv) and the unit header in the PDF.
Rows whose printed totals differ from the sum of the years are kept with the
printed totals and flagged (Thane City's totals cover 2021-22 only).

Usage: python build_blackspots.py <location-wise pdf> <district-wise csv> <fixes json> <out csv>
"""
import csv
import json
import re
import sys
import time
from pathlib import Path

import pdfplumber
import requests
from shapely.geometry import Point, shape

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from build_districts import BLACKSPOT_UNITS  # noqa: E402  district -> black-spot police units

UA = {"User-Agent": "MumbaiRegionRiskMap/2.0 (college project; data build)"}

CITY_UNITS = ["AMRAVATI CITY", "CH. SAMBHAJINAGAR CITY", "M-B-V-V", "MUMBAI CITY", "NAGPUR CITY",
              "NASHIK CITY", "NAVI MUMBAI", "PIMPARI-CHICHWAD", "PUNE CITY", "SOLAPUR CITY", "THANE CITY"]
RURAL_UNITS = ["AHMEDNAGAR", "AKOLA", "AMRAVATI RURAL", "BEED", "BHANDARA", "BULDHANA", "CH. SAMBHAJINAGAR RURAL",
               "CHANDRAPUR", "DHARASHIV", "DHULE", "GADCHIROLI", "GONDIA", "HINGOLI", "JALGAON", "JALNA", "KOLHAPUR",
               "LATUR", "NAGPUR RURAL", "NANDED", "NANDURBAR", "NASHIK RURAL", "PALGHAR", "PARBHANI", "PUNE RURAL",
               "RAIGAD", "RATNAGIRI", "SANGLI", "SATARA", "SINDHUDURG", "SOLAPUR RURAL", "THANE RURAL", "WARDHA",
               "WASHIM", "YAVATMAL"]
UNITS = CITY_UNITS + RURAL_UNITS  # header "n. Name" → UNITS[n-1]; header names are sometimes wrong, numbers aren't
MMR_UNITS = {"MUMBAI CITY", "NAVI MUMBAI", "THANE CITY", "M-B-V-V", "THANE RURAL", "PALGHAR", "RAIGAD"}

SECTIONS = {"National Highway (NH)": "nh", "State Highway (SH)": "sh", "Other Road (OR)": "or",
            "Main District Road (MDR)": "mdr", "Expressway (EW)": "ew"}
HEADER = re.compile(r"^\s*(\d+)\.\s+\S")
MH_BBOX = (15.6, 72.6, 22.1, 80.95)  # lat0, lng0, lat1, lng1


def num(s):
    d = re.sub(r"\D", "", s or "")
    return int(d) if d else None


def floats(s):
    return [float(x) for x in re.findall(r"\d{1,2}\.\d+", s or "")]


def coords(lat_cell, lng_cell):
    a, b = floats(lat_cell), floats(lng_cell)
    if len(a) == 2 and len(b) == 2 and max(a) < 25 < min(b):
        # start and end points stacked: "lat1 | lat2" and "lng1 | lng2" → midpoint if they're close
        (la1, la2), (ln1, ln2) = a, b
        lat, lng = ((la1 + la2) / 2, (ln1 + ln2) / 2) if abs(la1 - la2) + abs(ln1 - ln2) < 0.05 else (la1, ln1)
    elif len(a) >= 2:  # "lat | lng" stacked in one cell (start point), end point in the next
        lat, lng = a[0], a[1]
    elif a and b:
        lat, lng = a[0], b[0]
    else:
        return None, None
    if lat > lng:
        lat, lng = lng, lat
    lat, lng = round(lat, 6), round(lng, 6)
    ok = MH_BBOX[0] <= lat <= MH_BBOX[2] and MH_BBOX[1] <= lng <= MH_BBOX[3]
    return (lat, lng) if ok else (None, None)


def clean(s):
    return re.sub(r"\s+", " ", (s or "").replace("\n", " ")).strip()


def clean_place(s):
    # "Majiwada Mil" / "Ranjoli Naka R" / "Veer K.M. no not": the next cell's "Mile Stone …",
    # "Road Under Work" or "K.M. no not available" bleeds in.
    s = re.sub(r"\s*K\.M\. no not\b.*$", "", clean(s))
    s = re.sub(r"\s+(Mil|R)$", "", s)
    # The source mixes ALL CAPS and lower case; show everything in title case.
    if not any(ch.islower() for ch in s):
        keep = {"WEH", "EEH", "JVLR", "JNPT", "MIDC", "NH", "SH", "BKC", "APMC", "RTO", "ITI", "PUB", "LBS", "SV", "HP"}
        s = " ".join(w if w in keep or w.isdigit() else w.capitalize() for w in s.split(" "))
    return s


# Each unit's points must fall within ~10 km of its districts (commissionerates cross district lines).
EXTRA_DISTRICTS = {"NAVI MUMBAI": ["Raigad"], "M-B-V-V": ["Thane"], "MUMBAI CITY": ["Thane"], "THANE CITY": ["Mumbai"]}
BUFFER_DEG = 0.1


def unit_areas(districts_geojson):
    # The simplified district rings can self-intersect; buffer(0) repairs them.
    polys = {f["properties"]["name"]: shape(f["geometry"]).buffer(0) for f in json.load(open(districts_geojson))["features"]}
    unit_to_district = {u: d for d, us in BLACKSPOT_UNITS.items() for u in us}
    out = {}
    for u in UNITS:
        names = [unit_to_district[u]] + EXTRA_DISTRICTS.get(u, [])
        geom = polys[names[0]]
        for n in names[1:]:
            geom = geom.union(polys[n])
        out[u] = (names, geom.buffer(BUFFER_DEG))
    return out


NOISE = re.compile(r"\b(both lane|signal|naka|fhata|fata|phata|bridge|chowk|t point|opposite.*|opp\.?.*|near)\b", re.I)


def nominatim(q, area, cache):
    if q not in cache:
        minx, miny, maxx, maxy = area.bounds
        r = requests.get("https://nominatim.openstreetmap.org/search", headers=UA, timeout=20, params={
            "q": q, "format": "jsonv2", "limit": 3, "viewbox": f"{minx},{maxy},{maxx},{miny}", "bounded": 1})
        cache[q] = r.json() if r.ok else []
        time.sleep(1.1)  # Nominatim policy: max 1 request / second
    for hit in cache[q]:
        lat, lng = float(hit["lat"]), float(hit["lon"])
        if area.contains(Point(lng, lat)):
            return lat, lng, hit.get("display_name", "")
    return None


def geocode(row, names, area, cache):
    """Locate a row with no usable coordinates by name, kept only if it lands in the unit's area.

    Returns (lat, lng, matched name, exact?). The last resort is the police station itself,
    which is approximate (a few km) and is flagged so the model never trains on it.
    """
    place, ps = row["place"], re.sub(r"\b(tal|taluka|p\.?s\.?)\b\.?", "", row["police_station"], flags=re.I).strip()
    bare = re.sub(r"\s+", " ", NOISE.sub(" ", place)).strip(" ,/-")
    for q in (f"{place}, {ps}, {names[0]}, Maharashtra", f"{place}, {names[0]}, Maharashtra",
              f"{bare}, {ps}, Maharashtra", f"{bare}, {names[0]}, Maharashtra"):
        hit = nominatim(q, area, cache) if bare or q.startswith(place) else None
        if hit:
            return (*hit, True)
    hit = nominatim(f"{ps}, {names[0]}, Maharashtra", area, cache)
    return (*hit, False) if hit else None


def main(pdf_path, district_csv, fixes_path, out_path, districts_geojson, cache_path):
    expected = {r["unit"]: {k: int(r[k]) for k in ("nh", "sh", "or", "mdr", "ew")}
                for r in csv.DictReader(open(district_csv, encoding="utf-8"))}
    fixes = json.load(open(fixes_path, encoding="utf-8"))
    areas = unit_areas(districts_geojson)
    cache = json.load(open(cache_path, encoding="utf-8")) if Path(cache_path).exists() else {}

    rows, headers = [], {}
    section, unit = None, None
    for pno, page in enumerate(pdfplumber.open(pdf_path).pages, start=1):
        for table in page.extract_tables():
            for raw in table:
                cells = [c or "" for c in raw]
                text = " ".join(clean(c) for c in cells if c)
                for title, key in SECTIONS.items():
                    if title in text:
                        section = key
                # Unit header: "n. Name ... count" (sometimes just "n" with no name) spanning the row
                filled = [clean(c) for c in cells if clean(c)]
                head = next((clean(c) for c in cells[:3] if HEADER.match(clean(c))), None)
                if head and re.search(r"\bto\b", head, re.I):
                    unit = None  # "1. Amravati City to 11. Thane City … 0": no rows in this section
                    continue
                if head and not any(num(c) for c in cells[3:-1]):
                    unit = UNITS[int(HEADER.match(head).group(1)) - 1]
                    headers[(unit, section)] = num(cells[-1]) or 0
                    continue
                if len(filled) == 2 and all(re.fullmatch(r"\d+", f) for f in filled) and int(filled[0]) <= len(UNITS):
                    unit = UNITS[int(filled[0]) - 1]
                    headers[(unit, section)] = int(filled[1])
                    continue
                if len(cells) < 17 or unit is None:
                    continue
                sr = num(cells[-17])
                place = clean(cells[-13])
                yrs = [num(c) for c in cells[-10:-2]]
                # Skip the column-number row ("1 2 3 … 17") under each table header.
                if sr is None or not re.search(r"[A-Za-z]", place) or sum(v is not None for v in yrs) < 6:
                    continue
                lat, lng = coords(cells[-2], cells[-1])
                a21, a22, a23, at, f21, f22, f23, ft = yrs
                rows.append({
                    "id": f"{unit.lower().replace('. ', '-').replace(' ', '-')}-{section}-{sr}",
                    "unit": unit, "road_type": section.upper(), "sr": sr,
                    "police_station": clean(cells[-15]), "road": clean(cells[-14]), "place": clean_place(place),
                    "chainage_from": clean(cells[-12]), "chainage_to": clean(cells[-11]),
                    "crashes_2021": a21, "crashes_2022": a22, "crashes_2023": a23, "crashes_total": at,
                    "deaths_2021": f21, "deaths_2022": f22, "deaths_2023": f23, "deaths_total": ft,
                    "lat": lat, "lng": lng, "page": pno, "flags": [] if lat is not None else ["bad_coords"],
                })

    # Hand fixes (checked against the page images).
    by_id = {r["id"]: r for r in rows}
    for fx in fixes["rows"]:
        if fx["id"] in by_id:
            by_id[fx["id"]].update(fx["set"])
            by_id[fx["id"]]["flags"] = [f for f in by_id[fx["id"]]["flags"] if f not in fx.get("clears", [])]
            by_id[fx["id"]]["flags"].append("hand_fixed")
        else:
            rows.append({**fx["set"], "id": fx["id"], "flags": ["hand_added"]})
    rows.sort(key=lambda r: (UNITS.index(r["unit"]), list(SECTIONS.values()).index(r["road_type"].lower()), r["sr"]))

    # Coordinates must fall in the unit's own area; otherwise drop them (source errors like
    # MBVV rows placed in Delhi or Pune) and, for MMR units, geocode the place name instead.
    for r in rows:
        names, area = areas[r["unit"]]
        if r["lat"] is not None and not area.contains(Point(r["lng"], r["lat"])):
            r["lat"] = r["lng"] = None
            r["flags"].append("bad_coords")
        if r["lat"] is None and r["unit"] in MMR_UNITS:
            hit = geocode(r, names, area, cache)
            if hit:
                r["lat"], r["lng"] = round(hit[0], 6), round(hit[1], 6)
                r["flags"].append("geocoded" if hit[3] else "approx_police_station")
                r["geocoded_as"] = hit[2]
    json.dump(cache, open(cache_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # Thane City prints Total = 2021 + 2022 for every row, and its third year column is not
    # credible as 2023 (e.g. 40 "deaths" at one junction in a year). Keep the printed totals
    # (2021-22) and blank the third column rather than guess what it holds.
    for r in rows:
        if r["unit"] == "THANE CITY" and r["crashes_total"] == (r["crashes_2021"] or 0) + (r["crashes_2022"] or 0):
            r["crashes_2023"] = r["deaths_2023"] = None
            r["flags"].append("totals_2021_22_only")

    # Totals: keep the printed ones, flag disagreements with the yearly figures.
    for r in rows:
        for k in ("crashes", "deaths"):
            ys = [r[f"{k}_{y}"] for y in (2021, 2022, 2023)]
            if r[f"{k}_total"] is None:
                r[f"{k}_total"] = sum(v or 0 for v in ys)
            elif None not in ys and sum(ys) != r[f"{k}_total"]:
                r["flags"].append(f"{k}_total_mismatch")

    # Counts per unit and road type must match the district-wise list and the PDF headers.
    # Strict for MMR units (the model's labels); a warning elsewhere (highways layer only).
    problems, warnings = [], []
    for u in UNITS:
        for s in ("nh", "sh", "or", "mdr", "ew"):
            got = sum(1 for r in rows if r["unit"] == u and r["road_type"].lower() == s)
            want = expected[u][s]
            if got != want:
                msg = f"{u} {s}: parsed {got}, district-wise list {want}, PDF header {headers.get((u, s))}"
                (problems if u in MMR_UNITS else warnings).append(msg)
    total = len(rows)
    print(f"parsed {total} black spots (district-wise list: {sum(sum(v.values()) for v in expected.values())})")
    print(f"bad coordinates: {sum('bad_coords' in r['flags'] for r in rows)} - total mismatches: "
          f"{sum(any('mismatch' in f for f in r['flags']) for r in rows)}")
    mmr = [r for r in rows if r["unit"] in MMR_UNITS]
    print(f"MMR units: {len(mmr)} rows, bad coordinates {sum('bad_coords' in r['flags'] for r in mmr)}")
    for p in warnings:
        print("warning (non-MMR, rows lost at page breaks):", p)
    for p in problems:
        print("COUNT MISMATCH", p)

    fields = ["id", "unit", "road_type", "sr", "police_station", "road", "place", "chainage_from", "chainage_to",
              "crashes_2021", "crashes_2022", "crashes_2023", "crashes_total",
              "deaths_2021", "deaths_2022", "deaths_2023", "deaths_total", "lat", "lng", "page", "flags", "geocoded_as"]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for r in rows:
            w.writerow({**{k: r.get(k) for k in fields}, "flags": ";".join(r["flags"])})
    if problems:
        sys.exit("MMR count mismatches - fix blackspots_fixes.json")


if __name__ == "__main__":
    main(*sys.argv[1:7])
