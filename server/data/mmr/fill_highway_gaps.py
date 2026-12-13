"""Fill holes in the statewide highways layer (server/data/highways.geo.json, TRD §4d).

Some OSM stretches of a national highway carry no "NH" ref, so build_highways.py never saw them and the drawn
route had holes (up to 10 km, e.g. NH160 between Bhiwandi and Kasara). A line end is loose when no other line of
the route starts, ends or passes within 50 m of it. Each loose end is paired with the nearest loose end of another
line (under 15 km), the public OSRM router gives the driving route between them, and that road geometry is added.
Routes that wander (longer than 1.6x the straight gap + 2 km) are skipped. Idempotent: added lines are tagged in
meta.gapFills and replaced on each run. Usage: python3 fill_highway_gaps.py
"""
import json
import math
import time
import urllib.request
from pathlib import Path

PATH = Path(__file__).resolve().parents[1] / "highways.geo.json"
OSRM = "https://router.project-osrm.org/route/v1/driving/{},{};{},{}?overview=full&geometries=geojson"
KM = lambda a, b: math.hypot((a[0] - b[0]) * 105.0, (a[1] - b[1]) * 110.6)

d = json.loads(PATH.read_text())
old = {tuple(map(tuple, l)) for f in d.get("meta", {}).get("gapFills", []) for l in [f]}
fills_meta, added = [], 0
for f in d["features"]:
    g = f["geometry"]
    lines = [l for l in (g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]])
             if tuple(map(tuple, l)) not in old]  # drop fills from an earlier run
    pts = [(i, p) for i, l in enumerate(lines) for p in l]

    def near_other(i, end, r):
        return any(j != i and KM(p, end) <= r for j, p in pts)

    def parallel(i, j):
        # The other carriageway of the same road runs alongside: most of its points are within 600 m of this line.
        # Joining to it would draw a U-turn, so its ends are never a gap's other side.
        near = sum(1 for p in lines[j] if min(KM(p, q) for q in lines[i]) <= 0.6)
        return near >= 0.5 * len(lines[j])

    loose = [(i, end) for i, l in enumerate(lines) for end in (l[0], l[-1]) if not near_other(i, end, 0.05)]
    done, new = set(), []
    for i, end in loose:
        cands = [(j, e) for j, e in loose if j != i and KM(e, end) > 0.05 and not parallel(i, j) and not parallel(j, i)]
        if not cands:
            continue
        j, tgt = min(cands, key=lambda t: KM(t[1], end))
        gap = KM(tgt, end)
        if gap > 15:
            continue
        if True:
            key = tuple(sorted([(round(end[0], 3), round(end[1], 3)), (round(tgt[0], 3), round(tgt[1], 3))]))
            if key in done:
                continue
            done.add(key)
            try:
                r = json.load(urllib.request.urlopen(OSRM.format(end[0], end[1], tgt[0], tgt[1]), timeout=20))
                route = r["routes"][0]
            except Exception as e:  # noqa: BLE001
                print(f"  {f['properties']['id']}: OSRM failed at {end}: {e}")
                continue
            finally:
                time.sleep(1.1)  # stay well inside the demo server's fair use
            if route["distance"] / 1000 > 1.6 * gap + 2:
                print(f"  {f['properties']['id']}: skipped {gap:.1f} km gap at {end[1]:.3f},{end[0]:.3f} (road route {route['distance'] / 1000:.1f} km)")
                continue
            coords = [[round(x, 4), round(y, 4)] for x, y in route["geometry"]["coordinates"]]
            new.append(coords)
            fills_meta.append(coords)
            print(f"  {f['properties']['id']}: filled {gap:.1f} km gap at {end[1]:.3f},{end[0]:.3f}")
    f["geometry"] = {"type": "MultiLineString", "coordinates": lines + new}
    added += len(new)
d.setdefault("meta", {})["gapFills"] = fills_meta
d["meta"]["gapFillSource"] = "Holes filled with OSM road geometry via the OSRM router (fill_highway_gaps.py)"
PATH.write_text(json.dumps(d, separators=(",", ":")))
print(f"added {added} filler lines")
