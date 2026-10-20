"""Extract what the MMR model and the statewide highways layer need from an OSM extract.

Input: Geofabrik "India - Western Zone" PBF (download.geofabrik.de/asia/india/western-zone-latest.osm.pbf),
saved as raw/osm/western-zone-latest.osm.pbf (not committed; ~220 MB).

Outputs (raw/osm/, not committed — rebuild with this script):
  mmr_roads.json     highway ways touching the MMR bounding box: [id, tags, node ids, [[lng, lat], ...]]
  mmr_points.json    [lng, lat, kind] for traffic signals, crossings, bus stops, stations, schools,
                     colleges, hospitals, markets and shops
  mmr_landuse.json   [kind, [[lng, lat], ...]] commercial / retail / industrial landuse ways
  mmr_buildings.json [[lng, lat], ...] one centroid per building way (an activity / population proxy)
  state_highways.json motorway/trunk/primary ways in Maharashtra that carry an NH ref or are the
                      expressways (Samruddhi, Mumbai-Pune): [ref, id, class, name, [[lng, lat], ...]];
                      build_highways.py picks the TRD §4d routes from these

Source: © OpenStreetMap contributors (ODbL).
Usage: python extract_osm.py <pbf> <mmr.geo.json> <out dir> [--highways-only]
"""
import json
import re
import sys
from pathlib import Path

import osmium
from shapely.geometry import shape

ROAD_CLASSES = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary",
                "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street"}
KEEP_TAGS = ("highway", "name", "name:en", "alt_name", "ref", "lanes", "maxspeed", "oneway", "bridge", "layer",
             "junction", "tunnel")
MH_BBOX = (72.6, 15.6, 80.95, 22.1)  # lng0, lat0, lng1, lat1
# Statewide highways layer (TRD §4d): expressways by name/ref, every national highway by ref.
EXPRESSWAYS = [("samruddhi", re.compile(r"samruddhi|samrudhi|samriddhi|\bME-?2\b", re.I)),
               ("mumbai-pune-expressway", re.compile(r"mumbai\s*-?\s*pune expressway|yashwantrao chavan|\bMPE\b", re.I))]
NH_REF = re.compile(r"\bNH\s*-?\s*(\d+[A-Z]?)", re.I)


def point_kind(tags):
    hw, am = tags.get("highway"), tags.get("amenity")
    if hw == "traffic_signals":
        return "signals"
    if hw == "crossing" or tags.get("crossing"):
        return "crossing"
    if hw == "bus_stop" or (tags.get("public_transport") == "platform" and tags.get("bus") == "yes"):
        return "bus_stop"
    if tags.get("railway") in ("station", "halt"):
        return "station"
    if am in ("school", "college", "university"):
        return "school"
    if am in ("hospital", "clinic"):
        return "hospital"
    if am == "marketplace":
        return "market"
    if "shop" in tags:
        return "shop"
    return None


def main(pbf, border_path, out_dir, highways_only=False):
    out = Path(out_dir)
    minx, miny, maxx, maxy = shape(json.load(open(border_path))["geometry"]).bounds
    minx, miny, maxx, maxy = minx - 0.02, miny - 0.02, maxx + 0.02, maxy + 0.02

    def in_mmr(lng, lat):
        return minx <= lng <= maxx and miny <= lat <= maxy

    roads, points, landuse, highways, buildings = [], [], [], [], []
    fp = (osmium.FileProcessor(pbf)
          .with_locations()
          .with_filter(osmium.filter.EmptyTagFilter())
          .with_filter(osmium.filter.KeyFilter("highway", "shop", "amenity", "railway", "public_transport",
                                               "crossing", "landuse", "building")))
    n = 0
    for obj in fp:
        n += 1
        if n % 2_000_000 == 0:
            print(f"  {n:,} objects, {len(roads):,} roads, {len(points):,} points")
        tags = {t.k: t.v for t in obj.tags}
        if obj.is_node():
            loc = obj.location
            if not loc.valid() or not in_mmr(loc.lon, loc.lat):
                continue
            kind = point_kind(tags)
            if kind:
                points.append([round(loc.lon, 6), round(loc.lat, 6), kind])
        elif obj.is_way():
            try:
                coords = [(nd.lon, nd.lat) for nd in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(coords) < 2:
                continue
            if "building" in tags and len(coords) >= 4 and coords[0] == coords[-1]:
                cx = sum(x for x, _ in coords) / len(coords)
                cy = sum(y for _, y in coords) / len(coords)
                if in_mmr(cx, cy):
                    buildings.append([round(cx, 5), round(cy, 5)])
            hw = tags.get("highway")
            if hw in ROAD_CLASSES and any(in_mmr(x, y) for x, y in coords):
                roads.append([obj.id, {k: tags[k] for k in KEEP_TAGS if k in tags}, [nd.ref for nd in obj.nodes],
                              [[round(x, 6), round(y, 6)] for x, y in coords]])
            lu = tags.get("landuse")
            if lu in ("commercial", "retail", "industrial") and any(in_mmr(x, y) for x, y in coords) \
                    and coords[0] == coords[-1] and len(coords) >= 4:
                landuse.append([lu, [[round(x, 6), round(y, 6)] for x, y in coords]])
            if hw in ("motorway", "trunk", "primary") and \
                    any(MH_BBOX[0] <= x <= MH_BBOX[2] and MH_BBOX[1] <= y <= MH_BBOX[3] for x, y in coords):
                ref, name = tags.get("ref", ""), " ".join(tags.get(k, "") for k in ("name", "name:en", "alt_name"))
                key = next((hid for hid, rx in EXPRESSWAYS if rx.search(name) or rx.search(ref)), None)
                if key is None:
                    m = NH_REF.search(ref)
                    key = f"nh{m.group(1).lower()}" if m else None
                if key:
                    highways.append([key, obj.id, hw, tags.get("name", ""),
                                     [[round(x, 5), round(y, 5)] for x, y in coords]])

    print(f"done: {n:,} objects · {len(roads):,} MMR roads · {len(points):,} points · {len(landuse):,} landuse · {len(buildings):,} buildings · "
          f"{len(highways):,} highway ways")
    outputs = [("state_highways", highways)]
    if not highways_only:
        outputs += [("mmr_roads", roads), ("mmr_points", points), ("mmr_landuse", landuse), ("mmr_buildings", buildings)]
    for name, data in outputs:
        (out / f"{name}.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main(*sys.argv[1:4], highways_only="--highways-only" in sys.argv)
