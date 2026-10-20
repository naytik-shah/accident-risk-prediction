"""Small Overpass API client shared by the MMR build scripts.

Rotates through public mirrors with exponential backoff and caches every
response on disk (raw/osm/<name>.json), so builds are reproducible and the
public servers are hit once per query.
"""
import json
import time
from pathlib import Path

import requests

MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
UA = {"User-Agent": "MumbaiRegionRiskMap/2.0 (college project; data build)"}


def query(ql, cache_file, timeout=300, attempts=8):
    cache = Path(cache_file)
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    wait = 5
    for i in range(attempts):
        url = MIRRORS[i % len(MIRRORS)]
        try:
            r = requests.post(url, data={"data": ql}, headers=UA, timeout=timeout)
            if r.ok and r.text.lstrip().startswith("{"):
                data = r.json()
                if "remark" in data and not data.get("elements"):
                    raise RuntimeError(data["remark"])
                cache.parent.mkdir(parents=True, exist_ok=True)
                cache.write_text(json.dumps(data), encoding="utf-8")
                return data
            print(f"  {url}: HTTP {r.status_code}, retrying in {wait}s")
        except Exception as err:  # network errors, timeouts, server remarks
            print(f"  {url}: {err}, retrying in {wait}s")
        time.sleep(wait)
        wait = min(wait * 2, 120)
    raise RuntimeError(f"Overpass failed after {attempts} attempts: {cache.name}")
