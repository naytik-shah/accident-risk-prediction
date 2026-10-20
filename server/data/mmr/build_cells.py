"""Build the MMR road cells, their OSM features and labels for the hotspot model (TRD §13).

Grid: square cells of CELL_DEG (≈ 550 × 525 m) over the MMR border; a cell is kept when its centre is
inside the border and it holds at least MIN_ROAD_M of road.

Features (per cell, plus "_n" = sum over the cell and its 8 neighbours for the count-type ones):
  road length by class, highest class, lanes, speed limit, divided carriageway share, bridge/flyover
  length, curvature of main roads, gradient, junctions, arterial junctions, signals, crossings,
  bus stops, shops, schools/hospitals, rail-station distance, distance to motorway/trunk,
  commercial/industrial land-use share.

Labels (TRD §13):
  label = 1 when an exactly located official black spot (Highway Police 2021-23) snaps into the cell.
  weight = 1 + deaths 2021-23 at the black spots in the cell.
  exclude = 1 around black spots whose location is only approximate (police-station fallback), so
            they are neither positives nor negatives.
  Mumbai Traffic Police high-risk junctions that are NOT near an official black spot are located
  from OSM and kept out of training as an independent check (holdout).

Outputs: cells.json, blackspots_mmr.csv, junctions_mtp.csv
Usage: python build_cells.py   (paths are fixed relative to this folder)
"""
import csv
import json
import math
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import requests
from shapely.geometry import Point, Polygon, box, shape
from shapely.prepared import prep

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
CELL_DEG = 0.005
MIN_ROAD_M = 50
SNAP_MAJOR_M, SNAP_ANY_M = 300, 150
M_LAT = 110_574.0
M_LNG = 111_320.0 * math.cos(math.radians(19.1))
UA = {"User-Agent": "MumbaiRegionRiskMap/2.0 (college project; data build)"}

GROUP = {"motorway": "motorway", "motorway_link": "motorway", "trunk": "trunk", "trunk_link": "trunk",
         "primary": "primary", "primary_link": "primary", "secondary": "secondary", "secondary_link": "secondary",
         "tertiary": "tertiary", "tertiary_link": "tertiary", "unclassified": "minor", "residential": "minor",
         "living_street": "minor"}
GROUPS = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor"]
RANK = {g: i for i, g in enumerate(reversed(GROUPS))}  # minor 0 … motorway 5
MAJOR = {"motorway", "trunk", "primary", "secondary"}
ARTERIAL = {"trunk", "primary", "secondary", "tertiary"}
DEFAULT_SPEED = {"motorway": 80, "trunk": 60, "primary": 50, "secondary": 40, "tertiary": 40, "minor": 25}
DEFAULT_LANES = {"motorway": 6, "trunk": 6, "primary": 4, "secondary": 2, "tertiary": 2, "minor": 2}
POINT_KINDS = ["signals", "crossing", "bus_stop", "shop", "school", "hospital", "market"]

FEATURE_DESC = {
    "len_motorway": "Motorway / expressway length in the cell (m)",
    "len_trunk": "Trunk road length (m) — national highways and main arterials",
    "len_primary": "Primary road length (m)",
    "len_secondary": "Secondary road length (m)",
    "len_tertiary": "Tertiary road length (m)",
    "len_minor": "Minor / residential street length (m)",
    "top_class": "Highest road class in the cell (0 residential … 5 motorway)",
    "lanes_max": "Most lanes on any road in the cell",
    "speed_mean": "Length-weighted speed limit (km/h; OSM tag or class default)",
    "divided_share": "Share of main-road length that is a divided (one-way) carriageway",
    "bridge_m": "Main-road length on bridges or flyovers (m)",
    "curvature": "Turning of main roads (degrees per km)",
    "gradient": "Terrain slope across the cell (%)",
    "junctions": "Road junctions (3+ ways meeting)",
    "arterial_junctions": "Junctions where two main roads meet",
    "signals": "Traffic signals",
    "crossings": "Marked pedestrian crossings",
    "bus_stops": "Bus stops",
    "shops": "Shops",
    "schools_hospitals": "Schools, colleges and hospitals",
    "station_km": "Distance to the nearest railway station (km)",
    "trunk_km": "Distance to the nearest motorway or trunk road (km)",
    "landuse_commercial": "Share of the cell that is commercial / retail land",
    "landuse_industrial": "Share of the cell that is industrial land",
    "road_m": "Total road length (m)",
    "buildings": "Mapped buildings (an activity / population proxy)",
    "link_m": "Ramp / slip-road length (m): interchanges and flyover ramps",
    "signal_km": "Distance to the nearest traffic signal (km)",
    "crossing_km": "Distance to the nearest marked pedestrian crossing (km)",
    "bus_stop_km": "Distance to the nearest bus stop (km)",
}
NEIGHBOUR_SUMS = ["junctions", "arterial_junctions", "signals", "crossings", "bus_stops", "shops",
                  "schools_hospitals", "len_motorway", "len_trunk", "len_primary", "len_secondary", "road_m",
                  "buildings", "link_m"]
# 5 x 5 cells (~2.7 km): how urban / busy the wider neighbourhood is.
WIDE_SUMS = ["arterial_junctions", "bus_stops", "shops", "buildings", "signals", "len_primary"]
FEATURES = list(FEATURE_DESC) + [f"{k}_n" for k in NEIGHBOUR_SUMS] + [f"{k}_w" for k in WIDE_SUMS]
for k in NEIGHBOUR_SUMS:
    FEATURE_DESC[f"{k}_n"] = FEATURE_DESC[k] + ", this cell and its 8 neighbours"
for k in WIDE_SUMS:
    FEATURE_DESC[f"{k}_w"] = FEATURE_DESC[k] + ", within ~1.4 km (5 x 5 cells)"


def metres(a, b):
    return math.hypot((a[0] - b[0]) * M_LNG, (a[1] - b[1]) * M_LAT)


def bearing(a, b):
    return math.degrees(math.atan2((b[0] - a[0]) * M_LNG, (b[1] - a[1]) * M_LAT))


def parse_speed(v):
    m = re.match(r"\s*(\d+)", v or "")
    return int(m.group(1)) if m else None


def parse_lanes(v):
    m = re.match(r"\s*(\d+)", v or "")
    return int(m.group(1)) if m else None


class Grid:
    def __init__(self, bounds):
        minx, miny, maxx, maxy = bounds
        self.lng0 = math.floor(minx / CELL_DEG) * CELL_DEG
        self.lat0 = math.floor(miny / CELL_DEG) * CELL_DEG
        self.nc = int(math.ceil((maxx - self.lng0) / CELL_DEG)) + 1
        self.nr = int(math.ceil((maxy - self.lat0) / CELL_DEG)) + 1

    def rc(self, lng, lat):
        return int((lat - self.lat0) // CELL_DEG), int((lng - self.lng0) // CELL_DEG)

    def cid(self, lng, lat):
        r, c = self.rc(lng, lat)
        return r * self.nc + c

    def centre(self, cid):
        r, c = divmod(cid, self.nc)
        return self.lng0 + (c + 0.5) * CELL_DEG, self.lat0 + (r + 0.5) * CELL_DEG

    def neighbours(self, cid, radius=1):
        r, c = divmod(cid, self.nc)
        rng = range(-radius, radius + 1)
        return [(r + dr) * self.nc + (c + dc) for dr in rng for dc in rng]


def elevations(points, cache_path):
    """SRTM 90 m heights from the public OpenTopoData API (100 points per call, 1 call/s), cached on disk."""
    cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
    todo = [p for p in points if f"{p[1]:.4f},{p[0]:.4f}" not in cache]
    for i in range(0, len(todo), 100):
        batch = todo[i:i + 100]
        for attempt in range(6):
            try:
                r = requests.get("https://api.opentopodata.org/v1/srtm90m", timeout=60, headers=UA, params={
                    "locations": "|".join(f"{p[1]:.4f},{p[0]:.4f}" for p in batch)})
                r.raise_for_status()
                for p, res in zip(batch, r.json()["results"]):
                    cache[f"{p[1]:.4f},{p[0]:.4f}"] = res["elevation"]
                break
            except Exception as err:
                print(f"  elevation retry {attempt + 1}: {err}")
                time.sleep(5 * (attempt + 1))
        if i % 2000 == 0:
            print(f"  elevation {i + len(batch)}/{len(todo)}")
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(json.dumps(cache))
        time.sleep(1.05)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache))
    return {k: v for k, v in cache.items()}


def norm(s):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).split())


def main():
    border = shape(json.loads((HERE / "mmr.geo.json").read_text())["geometry"])
    border_p = prep(border)
    areas = json.loads((HERE / "areas.geo.json").read_text())["features"]
    area_shapes = [(a["properties"]["id"], a["properties"]["policeUnit"], prep(shape(a["geometry"])),
                    shape(a["geometry"])) for a in areas]
    grid = Grid(border.bounds)
    print(f"grid {grid.nr} x {grid.nc}")

    # ---------- roads → per-cell accumulators ----------
    roads = json.loads((RAW / "osm" / "mmr_roads.json").read_text(encoding="utf-8"))
    acc = defaultdict(lambda: defaultdict(float))
    pieces = defaultdict(list)  # cid -> [(lng, lat, rank, way index)] piece midpoints, for snapping
    node_inc = defaultdict(int)
    node_ways = defaultdict(set)
    node_xy = {}
    way_group = []
    trunk_pts = []
    for wi, (wid, tags, nodes, coords) in enumerate(roads):
        g = GROUP[tags["highway"]]
        way_group.append(g)
        major = g in MAJOR
        speed = parse_speed(tags.get("maxspeed")) or DEFAULT_SPEED[g]
        lanes = parse_lanes(tags.get("lanes")) or DEFAULT_LANES[g]
        oneway = tags.get("oneway") in ("yes", "1", "true") or tags.get("junction") == "roundabout"
        bridge = tags.get("bridge") not in (None, "no")
        for i, (nid, xy) in enumerate(zip(nodes, coords)):
            node_inc[nid] += 1 if i in (0, len(nodes) - 1) else 2
            node_ways[nid].add(wi)
            node_xy[nid] = xy
        for a, b in zip(coords, coords[1:]):
            seg = metres(a, b)
            if seg == 0:
                continue
            steps = max(1, int(seg // 60) + 1)
            for k in range(steps):
                t0, t1 = k / steps, (k + 1) / steps
                mx = a[0] + (b[0] - a[0]) * (t0 + t1) / 2
                my = a[1] + (b[1] - a[1]) * (t0 + t1) / 2
                L = seg / steps
                cid = grid.cid(mx, my)
                c = acc[cid]
                c[f"len_{g}"] += L
                c["road_m"] += L
                if tags["highway"].endswith("_link"):
                    c["link_m"] += L
                c["speed_x_len"] += speed * L
                c["lanes_max"] = max(c["lanes_max"], lanes)
                c["top_class"] = max(c["top_class"], RANK[g])
                if major:
                    c["major_m"] += L
                    if oneway:
                        c["oneway_major_m"] += L
                    if bridge:
                        c["bridge_m"] += L
                pieces[cid].append((mx, my, RANK[g], wi))
                if g in ("motorway", "trunk") and k == 0:
                    trunk_pts.append((mx, my))
        if major and len(coords) >= 3:
            for p0, p1, p2 in zip(coords, coords[1:], coords[2:]):
                if metres(p0, p1) < 5 or metres(p1, p2) < 5:
                    continue
                d = (bearing(p1, p2) - bearing(p0, p1) + 540) % 360 - 180
                acc[grid.cid(*p1)]["turn_deg"] += abs(d)
    print(f"roads: {len(roads):,} ways into {len(acc):,} cells")

    for nid, inc in node_inc.items():
        if inc < 3:
            continue
        cid = grid.cid(*node_xy[nid])
        acc[cid]["junctions"] += 1
        if sum(1 for wi in node_ways[nid] if way_group[wi] in ARTERIAL) >= 2:
            acc[cid]["arterial_junctions"] += 1

    # ---------- keep road cells inside the border ----------
    cells = [cid for cid, c in acc.items() if c["road_m"] >= MIN_ROAD_M and border_p.contains(Point(grid.centre(cid)))]
    cells.sort()
    index = {cid: i for i, cid in enumerate(cells)}
    n = len(cells)
    centres = np.array([grid.centre(cid) for cid in cells])
    print(f"road cells inside MMR: {n:,}")

    X = {f: np.zeros(n) for f in FEATURES}
    for cid, i in index.items():
        c = acc[cid]
        for g in GROUPS:
            X[f"len_{g}"][i] = c[f"len_{g}"]
        X["road_m"][i] = c["road_m"]
        X["top_class"][i] = c["top_class"]
        X["lanes_max"][i] = c["lanes_max"]
        X["speed_mean"][i] = c["speed_x_len"] / c["road_m"]
        X["divided_share"][i] = c["oneway_major_m"] / c["major_m"] if c["major_m"] else 0
        X["bridge_m"][i] = c["bridge_m"]
        X["link_m"][i] = c["link_m"]
        X["curvature"][i] = min(c["turn_deg"] / (c["major_m"] / 1000), 2000) if c["major_m"] > 100 else 0
        X["junctions"][i] = c["junctions"]
        X["arterial_junctions"][i] = c["arterial_junctions"]

    # ---------- points ----------
    pts = json.loads((RAW / "osm" / "mmr_points.json").read_text())
    stations = []
    near_pts = defaultdict(list)  # for "distance to the nearest …" features
    for lng, lat, kind in pts:
        if kind == "station":
            stations.append((lng, lat))
            continue
        if kind in ("signals", "crossing", "bus_stop"):
            near_pts[kind].append((lng, lat))
        i = index.get(grid.cid(lng, lat))
        if i is None:
            continue
        key = {"signals": "signals", "crossing": "crossings", "bus_stop": "bus_stops", "shop": "shops",
               "market": "shops", "school": "schools_hospitals", "hospital": "schools_hospitals"}[kind]
        X[key][i] += 1

    def nearest_km(targets):
        t = np.array(targets)
        out = np.empty(n)
        for s in range(0, n, 400):
            dx = (centres[s:s + 400, None, 0] - t[None, :, 0]) * M_LNG
            dy = (centres[s:s + 400, None, 1] - t[None, :, 1]) * M_LAT
            out[s:s + 400] = np.sqrt(dx * dx + dy * dy).min(axis=1) / 1000
        return out

    X["station_km"] = nearest_km(stations)
    X["trunk_km"] = nearest_km(trunk_pts)
    for feat, kind in (("signal_km", "signals"), ("crossing_km", "crossing"), ("bus_stop_km", "bus_stop")):
        X[feat] = nearest_km(near_pts[kind])
    for lng, lat in json.loads((RAW / "osm" / "mmr_buildings.json").read_text()):
        i = index.get(grid.cid(lng, lat))
        if i is not None:
            X["buildings"][i] += 1
    print(f"stations: {len(stations)}, motorway/trunk sample points: {len(trunk_pts):,}")

    # ---------- land use ----------
    cell_area = CELL_DEG * CELL_DEG
    for kind, ring in json.loads((RAW / "osm" / "mmr_landuse.json").read_text()):
        try:
            poly = Polygon(ring).buffer(0)
        except Exception:
            continue
        if poly.is_empty:
            continue
        minx, miny, maxx, maxy = poly.bounds
        r0, c0 = grid.rc(minx, miny)
        r1, c1 = grid.rc(maxx, maxy)
        key = "landuse_industrial" if kind == "industrial" else "landuse_commercial"
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                i = index.get(r * grid.nc + c)
                if i is None:
                    continue
                x0, y0 = grid.lng0 + c * CELL_DEG, grid.lat0 + r * CELL_DEG
                X[key][i] = min(1.0, X[key][i] + poly.intersection(box(x0, y0, x0 + CELL_DEG, y0 + CELL_DEG)).area / cell_area)

    # ---------- elevation → gradient ----------
    need = set()
    for cid in cells:
        r, c = divmod(cid, grid.nc)
        for dr, dc in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
            need.add((r + dr) * grid.nc + (c + dc))
    need_pts = [grid.centre(cid) for cid in sorted(need)]
    print(f"elevation points: {len(need_pts):,}")
    elev = elevations(need_pts, RAW / "elevation" / "cells_srtm90m.json")
    ev = lambda cid: elev.get("{1:.4f},{0:.4f}".format(*grid.centre(cid)))  # noqa: E731
    elevation = np.zeros(n)
    for cid, i in index.items():
        e0 = ev(cid)
        elevation[i] = e0 or 0
        r, c = divmod(cid, grid.nc)
        slopes = []
        for dr, dc, dist in ((1, 0, CELL_DEG * M_LAT), (-1, 0, CELL_DEG * M_LAT), (0, 1, CELL_DEG * M_LNG), (0, -1, CELL_DEG * M_LNG)):
            e1 = ev((r + dr) * grid.nc + (c + dc))
            if e0 is not None and e1 is not None:
                slopes.append(abs(e1 - e0) / dist * 100)
        X["gradient"][i] = max(slopes) if slopes else 0

    # ---------- neighbourhood sums ----------
    for k in NEIGHBOUR_SUMS:
        base = X[k]
        out = np.zeros(n)
        for cid, i in index.items():
            out[i] = sum(base[index[nb]] for nb in grid.neighbours(cid) if nb in index)
        X[f"{k}_n"] = out
    for k in WIDE_SUMS:
        base = X[k]
        out = np.zeros(n)
        for cid, i in index.items():
            out[i] = sum(base[index[nb]] for nb in grid.neighbours(cid, 2) if nb in index)
        X[f"{k}_w"] = out

    # ---------- areas ----------
    area_of = []
    unit_of = []
    for lng, lat in centres:
        p = Point(lng, lat)
        hit = next(((aid, unit) for aid, unit, pp, _ in area_shapes if pp.contains(p)), None)
        if hit is None:
            aid, unit, _, geom = min(area_shapes, key=lambda a: a[3].distance(p))
            hit = (aid, unit)
        area_of.append(hit[0])
        unit_of.append(hit[1])

    # ---------- black spots → labels ----------
    def snap(lng, lat):
        r, c = grid.rc(lng, lat)
        best = {True: (None, 1e9), False: (None, 1e9)}
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                for mx, my, rank, wi in pieces.get((r + dr) * grid.nc + (c + dc), ()):
                    d = metres((lng, lat), (mx, my))
                    main_road = rank >= RANK["tertiary"]
                    if d < best[main_road][1]:
                        best[main_road] = ((mx, my), d)
        if best[True][1] <= SNAP_MAJOR_M:
            return best[True]
        if best[False][1] <= SNAP_ANY_M:
            return best[False]
        return None, None

    label = np.zeros(n, dtype=int)
    weight = np.ones(n)
    exclude = np.zeros(n, dtype=int)
    cell_spots = defaultdict(list)
    bs_rows = []
    for r in csv.DictReader(open(HERE.parent / "blackspots_state.csv", encoding="utf-8")):
        if not r["lat"]:
            continue
        lng, lat = float(r["lng"]), float(r["lat"])
        if not border.buffer(0.003).contains(Point(lng, lat)):
            continue
        approx = "approx_police_station" in r["flags"]
        (s, d) = (None, None) if approx else snap(lng, lat)
        slng, slat = s if s else (lng, lat)
        cid = grid.cid(slng, slat)
        i = index.get(cid)
        if i is None:  # snapped point fell in a cell we dropped: use the nearest kept cell
            j = int(np.argmin((centres[:, 0] - slng) ** 2 + (centres[:, 1] - slat) ** 2))
            i, cid = j, cells[j]
        if approx:
            for nb in grid.neighbours(cid):
                if nb in index:
                    exclude[index[nb]] = 1
        else:
            label[i] = 1
            weight[i] += int(r["deaths_total"] or 0)
            cell_spots[i].append(r["id"])
        bs_rows.append({**{k: r[k] for k in ("id", "unit", "road_type", "sr", "police_station", "road", "place",
                                             "crashes_2021", "crashes_2022", "crashes_2023", "crashes_total",
                                             "deaths_2021", "deaths_2022", "deaths_2023", "deaths_total", "flags")},
                        "lat": lat, "lng": lng, "snap_lat": round(slat, 6), "snap_lng": round(slng, 6),
                        "snap_m": round(d) if d is not None else "", "approx": int(approx),
                        "cell": cid, "area": area_of[i]})
    exclude[label == 1] = 0
    print(f"black spots in MMR: {len(bs_rows)} ({sum(r['approx'] for r in bs_rows)} approximate) -> "
          f"{int(label.sum())} positive cells, {int(exclude.sum())} excluded cells")

    with open(HERE / "blackspots_mmr.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(bs_rows[0]))
        w.writeheader()
        w.writerows(bs_rows)

    # ---------- Mumbai Traffic Police junctions (holdout) ----------
    name_ways = defaultdict(list)
    for wi, (wid, tags, nodes, coords) in enumerate(roads):
        nm = norm(" ".join(tags.get(k, "") for k in ("name", "name:en", "alt_name")))
        if nm:
            name_ways[nm].append(wi)

    def ways_matching(q):
        toks = norm(q).split()
        return [wi for nm, wis in name_ways.items() if all(t in nm.split() for t in toks) for wi in wis]

    def locate_pair(a, b):
        wa, wb = set(ways_matching(a)), set(ways_matching(b))
        if not wa or not wb:
            return None, f"no OSM road named like '{a if not wa else b}'"
        na = {nid for wi in wa for nid in roads[wi][2]}
        shared = [node_xy[nid] for wi in wb for nid in roads[wi][2] if nid in na]
        if not shared:
            best = (None, 1e9)
            pa = [xy for wi in wa for xy in roads[wi][3]]
            pb = [xy for wi in wb for xy in roads[wi][3]]
            A, B = np.array(pa), np.array(pb)
            for s in range(0, len(A), 2000):
                d = np.hypot((A[s:s + 2000, None, 0] - B[None, :, 0]) * M_LNG, (A[s:s + 2000, None, 1] - B[None, :, 1]) * M_LAT)
                k = np.unravel_index(np.argmin(d), d.shape)
                if d[k] < best[1]:
                    best = (((A[s + k[0]][0] + B[k[1]][0]) / 2, (A[s + k[0]][1] + B[k[1]][1]) / 2), d[k])
            if best[1] > 150:  # flyovers keep named roads ~100 m apart at an interchange
                return None, f"roads never meet (closest {best[1]:.0f} m)"
            shared = [best[0]]
        xs, ys = [p[0] for p in shared], [p[1] for p in shared]
        spread = metres((min(xs), min(ys)), (max(xs), max(ys)))
        if spread > 600:
            return None, f"ambiguous: meets in several places ({spread:.0f} m apart)"
        return (sum(xs) / len(xs), sum(ys) / len(ys)), "OSM: where the two named roads meet"

    def locate_search(q):
        minx, miny, maxx, maxy = border.bounds
        r = requests.get("https://nominatim.openstreetmap.org/search", headers=UA, timeout=20, params={
            "q": q, "format": "jsonv2", "limit": 1, "viewbox": f"{minx},{maxy},{maxx},{miny}", "bounded": 1})
        time.sleep(1.1)
        hits = r.json() if r.ok else []
        if not hits:
            return None, "not found by name"
        return (float(hits[0]["lon"]), float(hits[0]["lat"])), f"Nominatim: {hits[0].get('display_name', '')[:80]}"

    spots_xy = [(float(r["snap_lng"]), float(r["snap_lat"])) for r in bs_rows if not r["approx"]]
    jrows = []
    for r in csv.DictReader(open(HERE / "junctions_mtp_src.csv", encoding="utf-8")):
        kind, _, q = r["locate"].partition(":")
        xy, how = locate_pair(*q.split("|")) if kind == "pair" else locate_search(q)
        row = {**{k: r[k] for k in ("name", "report", "table", "period", "deaths", "serious_injuries")},
               "lat": "", "lng": "", "located_by": how, "near_blackspot_m": "", "cell": "", "holdout": 0}
        if xy:
            near = min(metres(xy, s) for s in spots_xy)
            i = index.get(grid.cid(*xy))
            row.update(lat=round(xy[1], 6), lng=round(xy[0], 6), near_blackspot_m=round(near),
                       cell=cells[i] if i is not None else "", holdout=int(near > 300 and i is not None))
        jrows.append(row)
        print(f"  {'OK ' if xy else '-- '} {r['name'][:60]:60} {how[:70]}")
    with open(HERE / "junctions_mtp.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(jrows[0]))
        w.writeheader()
        w.writerows(jrows)
    holdout = np.zeros(n, dtype=int)
    for r in jrows:
        if r["holdout"]:
            holdout[index[r["cell"]]] = 1
    print(f"MTP junctions: {len(jrows)}, located {sum(1 for r in jrows if r['lat'] != '')}, "
          f"holdout (not near a black spot) {int(holdout.sum())} cells")

    # ---------- write ----------
    def col(a, nd=2):
        return [round(float(v), nd) for v in a]

    out = {
        "meta": {
            "cellDeg": CELL_DEG, "origin": [round(grid.lat0, 6), round(grid.lng0, 6)], "nRows": grid.nr, "nCols": grid.nc,
            "features": FEATURES, "featureDesc": FEATURE_DESC, "built": time.strftime("%Y-%m-%d"),
            "sources": {"roads": "OpenStreetMap contributors (ODbL), Geofabrik India Western Zone extract",
                        "elevation": "SRTM 90 m via the OpenTopoData public API",
                        "labels": "Highway Traffic Police, Maharashtra: Black Spot 2021-2023 (location-wise)",
                        "holdout": "Mumbai Traffic Police annual road safety reports 2020-2023: high-risk junction tables"},
            "counts": {"cells": n, "positives": int(label.sum()), "excluded": int(exclude.sum()),
                       "holdout": int(holdout.sum())},
        },
        "cells": {
            "id": cells, "lat": col(centres[:, 1], 5), "lng": col(centres[:, 0], 5), "area": area_of, "unit": unit_of,
            "elevation": col(elevation, 0), "label": label.tolist(), "weight": col(weight, 0),
            "exclude": exclude.tolist(), "holdout": holdout.tolist(),
            "blackspots": [";".join(cell_spots.get(i, [])) for i in range(n)],
            "X": {f: col(X[f], 3) for f in FEATURES},
        },
    }
    (HERE / "cells.json").write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote cells.json ({(HERE / 'cells.json').stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    sys.exit(main())
