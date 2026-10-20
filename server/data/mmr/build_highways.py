"""Build server/data/highways.geo.json — the statewide view's major-highways layer (TRD §4d).

Routes (from OSM refs, checked against where they run):
  Samruddhi Mahamarg (ME-2) · Mumbai-Pune Expressway (MPE) · NH48 (Mumbai-Ahmedabad via Palghar, and
  Mumbai-Pune-Kolhapur, i.e. the old Mumbai-Pune highway) · NH66 (Mumbai-Goa) ·
  Mumbai-Nashik-Dhule-Nagpur = NH160 (Thane-Kasara-Nashik) + NH60 (Nashik-Malegaon-Dhule) + NH53 (Dhule-Nagpur)

Each route is cut into ~10 km segments (one weather/score point each, scored live by the server) and
gets the official black spots (Highway Police 2021-23) within 1 km of it.

Usage: python build_highways.py
"""
import csv
import json
import math
from pathlib import Path

from shapely.geometry import LineString, MultiLineString, Point, mapping, shape
from shapely.ops import linemerge, unary_union
from shapely.strtree import STRtree

HERE = Path(__file__).resolve().parent
ROUTES = {
    "samruddhi": {"name": "Samruddhi Mahamarg", "short": "Samruddhi", "parts": [("samruddhi", None)]},
    "mumbai-pune-expressway": {"name": "Mumbai-Pune Expressway", "short": "Mumbai-Pune Expwy",
                               "parts": [("mumbai-pune-expressway", None)]},
    "nh48": {"name": "NH48: Mumbai-Ahmedabad and Mumbai-Pune-Kolhapur", "short": "NH48", "parts": [("nh48", None)]},
    "nh66": {"name": "NH66: Mumbai-Goa", "short": "NH66", "parts": [("nh66", None)]},
    "mumbai-nagpur-nh": {"name": "Mumbai-Nashik-Dhule-Nagpur (NH160, NH60, NH53)", "short": "Mumbai-Nagpur NH",
                         "parts": [("nh160", lambda x, y: y > 18.95 and x < 73.95),   # Thane - Kasara - Nashik
                                   ("nh60", lambda x, y: y > 19.95),                  # Nashik - Malegaon - Dhule
                                   ("nh53", None)]},                                  # Dhule - Nagpur
}
SEGMENT_KM = 10
M_LAT, M_LNG = 110_574.0, 111_320.0 * math.cos(math.radians(19.5))


def km(a, b):
    return math.hypot((a[0] - b[0]) * M_LNG, (a[1] - b[1]) * M_LAT) / 1000


def segments(lines):
    """Cut lines into ~SEGMENT_KM pieces; skip pieces that duplicate another carriageway."""
    out = []
    for line in lines:
        pts = list(line.coords)
        cur, acc = [pts[0]], 0.0
        for a, b in zip(pts, pts[1:]):
            acc += km(a, b)
            cur.append(b)
            if acc >= SEGMENT_KM:
                out.append((cur, acc))
                cur, acc = [b], 0.0
        if acc >= SEGMENT_KM / 3:
            out.append((cur, acc))
    kept = []
    for coords, length in out:
        mid = coords[len(coords) // 2]
        if all(km(mid, k["mid"]) > 3 for k in kept):
            kept.append({"mid": mid, "coords": coords, "km": length})
    return kept


def lines_of(g):
    """All LineStrings inside a (possibly mixed) geometry."""
    if g.is_empty:
        return []
    if isinstance(g, LineString):
        return [g]
    return [x for part in getattr(g, "geoms", []) for x in lines_of(part)]


def main():
    # Routes are clipped to Maharashtra (NH48 and NH53 also run through Gujarat, Karnataka, Chhattisgarh).
    state = shape(json.loads((HERE.parent / "maharashtra.geo.json").read_text())["geometry"]).buffer(0.02)
    ways = json.loads((HERE / "raw" / "osm" / "state_highways.json").read_text())
    spots = [r for r in csv.DictReader(open(HERE.parent / "blackspots_state.csv", encoding="utf-8")) if r["lat"]]
    features, segs = [], []
    route_geoms = {}
    for rid, route in ROUTES.items():
        lines = []
        for key, keep in route["parts"]:
            for k, wid, cls, name, coords in ways:
                if k != key:
                    continue
                if keep and not all(keep(x, y) for x, y in coords):
                    continue
                lines.append(LineString(coords))
        merged = linemerge(unary_union(lines))
        parts = [p for p in lines_of(merged.intersection(state)) if p.length > 0.002]
        route_geoms[rid] = MultiLineString(parts)
        simple = MultiLineString([p.simplify(0.0015) for p in parts])
        length = sum(km(a, b) for p in parts for a, b in zip(p.coords, list(p.coords)[1:]))
        rsegs = segments(parts)
        for i, s in enumerate(rsegs):
            segs.append({"id": f"{rid}-{i + 1}", "route": rid, "lat": round(s["mid"][1], 5), "lng": round(s["mid"][0], 5),
                         "km": round(s["km"], 1),
                         "coords": [[round(x, 4), round(y, 4)] for x, y in LineString(s["coords"]).simplify(0.002).coords]})
        features.append({"type": "Feature", "properties": {"id": rid, "name": route["name"], "short": route["short"],
                                                           "carriagewayKm": round(length), "segments": len(rsegs)},
                         "geometry": mapping(simple)})
        print(f"{rid:24} {len(lines):5} ways · {length:6.0f} km of carriageway · {len(rsegs)} segments")

    # Black spots within ~1 km of a route (nearest route wins).
    tree_ids = list(route_geoms)
    tree = STRtree([route_geoms[r] for r in tree_ids])
    bs = []
    for r in spots:
        p = Point(float(r["lng"]), float(r["lat"]))
        i = tree.nearest(p)
        d = route_geoms[tree_ids[i]].distance(p) * M_LAT / 1000
        if d <= 1.0:
            bs.append({"id": r["id"], "route": tree_ids[i], "unit": r["unit"], "place": r["place"], "road": r["road"],
                       "lat": float(r["lat"]), "lng": float(r["lng"]), "crashes": int(r["crashes_total"] or 0),
                       "deaths": int(r["deaths_total"] or 0),
                       "years": {y: {"crashes": r[f"crashes_{y}"] or None, "deaths": r[f"deaths_{y}"] or None}
                                 for y in ("2021", "2022", "2023")},
                       "approx": "approx_police_station" in r["flags"], "distanceKm": round(d, 2)})
    for rid in ROUTES:
        n = sum(1 for b in bs if b["route"] == rid)
        print(f"  {rid:24} black spots within 1 km: {n}")
    out = {"type": "FeatureCollection",
           "meta": {"source": "OpenStreetMap contributors (ODbL); black spots: Highway Traffic Police, Maharashtra, "
                              "Black Spot 2021-2023", "segmentKm": SEGMENT_KM},
           "features": features, "segments": segs, "blackspots": bs}
    (HERE.parent / "highways.geo.json").write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote highways.geo.json: {len(segs)} segments, {len(bs)} black spots, "
          f"{(HERE.parent / 'highways.geo.json').stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
