"""Build the MMR border (mmr.geo.json) and the MMR areas (areas.geo.json) from OSM.

Border (TRD §12): Mumbai City + Mumbai Suburban districts, plus these talukas:
  Thane: Thane, Kalyan, Ulhasnagar, Ambernath, Bhiwandi
  Palghar: Vasai, Palghar
  Raigad: Panvel, Uran, Karjat, Khalapur, Pen, Alibag
MMRDA's notified region also takes in parts of Murbad, Shahapur and Wada; those
partial talukas are left out (approximation, stated in the UI and docs).

Areas (PRD §7, TRD §16): BMC's 24 wards, the other municipal corporations and
councils (OSM admin_level 8), and what is left of each taluka after removing them
("<Taluka> rural"). Every area is tagged with the police unit whose official 2022
numbers its card shows (server/data/raw/mh_crashes_2022.csv). Mapping notes:
  - Commissionerate borders don't follow municipal ones exactly; the mapping is the
    best fit and is labelled "police unit" in the UI, never as the area's own numbers.

Source: © OpenStreetMap contributors (ODbL), via the Overpass API.
Usage: python build_areas.py <crashes_2022.csv> <out dir>
"""
import csv
import json
import sys
from pathlib import Path

from shapely.geometry import LineString, MultiPolygon, Polygon, mapping
from shapely.ops import polygonize, unary_union

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from overpass import query  # noqa: E402

MUMBAI_DISTRICTS = {7964376: "Mumbai City", 7964375: "Mumbai Suburban"}
TALUKAS = {  # OSM relation → (name, police unit for the taluka's rural remainder)
    10351344: ("Thane", "THANE RURAL"), 10351345: ("Kalyan", "THANE RURAL"),
    10351346: ("Ulhasnagar", "THANE CITY"), 10351347: ("Ambernath", "THANE RURAL"),
    10351350: ("Bhiwandi", "THANE RURAL"), 10350460: ("Vasai", "M-B-V-V"),
    10350461: ("Palghar", "PALGHAR"), 10353552: ("Panvel", "NAVI MUMBAI"),
    10353549: ("Uran", "NAVI MUMBAI"), 10353551: ("Karjat", "RAIGAD"),
    10353550: ("Khalapur", "RAIGAD"), 10353548: ("Pen", "RAIGAD"), 10353547: ("Alibag", "RAIGAD"),
}
URBAN = {  # OSM admin_level 8 → (display name, kind, police unit)
    7120000: ("Thane", "Municipal Corporation", "THANE CITY"),
    13184538: ("Kalyan-Dombivli", "Municipal Corporation", "THANE CITY"),
    13180880: ("Navi Mumbai", "Municipal Corporation", "NAVI MUMBAI"),
    13180677: ("Mira-Bhayandar", "Municipal Corporation", "M-B-V-V"),
    13253971: ("Vasai-Virar", "Municipal Corporation", "M-B-V-V"),
    13184109: ("Bhiwandi-Nizampur", "Municipal Corporation", "THANE CITY"),
    13184432: ("Ulhasnagar", "Municipal Corporation", "THANE CITY"),
    13182526: ("Panvel", "Municipal Corporation", "NAVI MUMBAI"),
    13184373: ("Ambernath", "Municipal Council", "THANE CITY"),
    7119985: ("Kulgaon-Badlapur", "Municipal Council", "THANE CITY"),
}
WARD_IDS = list(range(7885376, 7885400))  # BMC A … T wards (admin_level 10)
UNIT_LABEL = {"MUMBAI CITY": "Mumbai Police (Mumbai City + Suburban)", "THANE CITY": "Thane Police Commissionerate",
              "NAVI MUMBAI": "Navi Mumbai Police Commissionerate", "M-B-V-V": "Mira-Bhayandar Vasai-Virar Police",
              "THANE RURAL": "Thane Rural Police", "PALGHAR": "Palghar Police", "RAIGAD": "Raigad Police"}
CRASH_UNIT = {"MUMBAI CITY": "MUMBAI CITY", "THANE CITY": "THANE CITY", "NAVI MUMBAI": "NAVI MUMBAI",
              "M-B-V-V": "MIRA-BHAYANDER - VASAI-VIRAR", "THANE RURAL": "THANE (R)", "PALGHAR": "PALGHAR",
              "RAIGAD": "RAIGAD"}
SIMPLIFY = 0.0006  # ≈ 60 m
MIN_RURAL_KM2 = 4


def relation_geoms(ids, name):
    ql = f"[out:json][timeout:300];rel(id:{','.join(map(str, ids))});out geom;"
    data = query(ql, HERE / "raw" / "osm" / f"{name}.json")
    out = {}
    for el in data["elements"]:
        outer, inner = [], []
        for m in el.get("members", []):
            if m["type"] != "way" or "geometry" not in m:
                continue
            line = LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
            (inner if m.get("role") == "inner" else outer).append(line)
        poly = unary_union(list(polygonize(unary_union(outer))))
        if inner:
            poly = poly.difference(unary_union(list(polygonize(unary_union(inner)))))
        out[el["id"]] = poly.buffer(0)
    missing = set(ids) - set(out)
    assert not missing, f"missing relations {missing}"
    return out


def km2(g):
    # rough equal-area at ~19°N: 1° lat ≈ 110.6 km, 1° lng ≈ 105.2 km
    return g.area * 110.6 * 105.2


def polygonal(g):
    if isinstance(g, (Polygon, MultiPolygon)):
        return g
    return unary_union([p for p in getattr(g, "geoms", []) if isinstance(p, (Polygon, MultiPolygon))])


def main(crashes_csv, out_dir):
    out_dir = Path(out_dir)
    crashes = {r["unit"]: r for r in csv.DictReader(open(crashes_csv, encoding="utf-8"))}

    districts = relation_geoms(list(MUMBAI_DISTRICTS), "mumbai_districts")
    talukas = relation_geoms(list(TALUKAS), "mmr_talukas")
    urban = relation_geoms(list(URBAN), "mmr_urban_bodies")
    wards = relation_geoms(WARD_IDS, "bmc_wards")
    ward_tags = {e["id"]: e["tags"] for e in json.loads((HERE / "raw/osm/admin_7_10_tags.json").read_text())["elements"]}

    border = unary_union(list(districts.values()) + list(talukas.values())).buffer(0)
    border = polygonal(border.buffer(0.0005).buffer(-0.0005))  # close slivers between neighbouring polygons
    mumbai = unary_union(list(districts.values()))

    def unit_stats(unit):
        r = crashes[CRASH_UNIT[unit]]
        return {"policeUnit": unit, "policeUnitLabel": UNIT_LABEL[unit], "unitCrashes2022": int(r["crashes"]),
                "unitDeaths2022": int(r["deaths"]), "unitGrievous2022": int(r["grievous_injured"]),
                "unitMinor2022": int(r["minor_injured"])}

    features = []

    def add(fid, name, kind, unit, geom):
        geom = polygonal(geom.intersection(border).simplify(SIMPLIFY, preserve_topology=True))
        if geom.is_empty:
            return
        features.append({"type": "Feature", "properties": {"id": fid, "name": name, "kind": kind,
                         "areaKm2": round(km2(geom), 1), **unit_stats(unit)}, "geometry": mapping(geom)})

    for wid in WARD_IDS:
        label = ward_tags[wid]["name"].replace(" Ward", "")
        add(f"bmc-{label.lower().replace('/', '')}", f"{label} Ward (BMC)", "BMC ward", "MUMBAI CITY", wards[wid])
    # Urban bodies; later ones lose overlaps to earlier ones (OSM polygons overlap at edges).
    taken = mumbai
    for rid, (name, kind, unit) in URBAN.items():
        g = urban[rid].difference(taken)
        add(f"ulb-{name.lower().replace(' ', '-')}", name, kind, unit, g)
        taken = taken.union(urban[rid])
    for rid, (name, unit) in TALUKAS.items():
        rest = talukas[rid].difference(taken)
        if km2(rest.intersection(border)) >= MIN_RURAL_KM2:
            add(f"rural-{name.lower()}", f"{name} (rest of taluka)", "Taluka, outside city limits", unit, rest)

    # Mumbai parts outside any OSM ward polygon (if any) would be a gap: report it.
    ward_union = unary_union([wards[w] for w in WARD_IDS])
    gap = km2(mumbai.intersection(border).difference(ward_union))
    print(f"MMR border: {km2(border):.0f} km² · areas: {len(features)} · Mumbai not covered by wards: {gap:.1f} km²")
    for f in features:
        p = f["properties"]
        print(f"  {p['id']:32} {p['areaKm2']:>8} km²  {p['policeUnit']}")

    border_out = {"type": "Feature", "properties": {
        "name": "Mumbai Metropolitan Region", "source": "OpenStreetMap contributors (ODbL), via Overpass",
        "note": "Mumbai City + Suburban, and the talukas Thane, Kalyan, Ulhasnagar, Ambernath, Bhiwandi, Vasai, Palghar, "
                "Panvel, Uran, Karjat, Khalapur, Pen, Alibag. MMRDA's region also includes parts of Murbad, Shahapur "
                "and Wada, which are left out.",
        "areaKm2": round(km2(border))}, "geometry": mapping(border.simplify(SIMPLIFY, preserve_topology=True))}
    (out_dir / "mmr.geo.json").write_text(json.dumps(border_out, separators=(",", ":")))
    (out_dir / "areas.geo.json").write_text(json.dumps({
        "type": "FeatureCollection",
        "meta": {"source": "OpenStreetMap contributors (ODbL), via Overpass", "crashSource":
                 "Maharashtra Road Crash Report 2022, Highway Traffic Police (police-unit totals)",
                 "note": "Police-unit figures cover the whole unit, not the area; unit borders follow police "
                         "jurisdictions, matched to areas as a best fit."},
        "features": features}, separators=(",", ":")))


if __name__ == "__main__":
    main(*sys.argv[1:3])
