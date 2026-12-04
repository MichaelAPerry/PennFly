"""Fetch -> normalize to EPSG:4326 -> validate -> write data/dist/. Safe to rerun; output is replaced atomically.

Usage: uv run python -m pennfly_ingest.build [--phase 1] [--only game_lands,counties]
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
from pathlib import Path

from shapely import clip_by_rect, make_valid
from shapely.geometry import mapping, shape

from . import arcgis
from .normalize import PA_BBOX, check_layer, normalize_feature

REPO = Path(__file__).resolve().parents[2]
SOURCES = REPO / "data" / "sources.json"
DIST = REPO / "data" / "dist"

# Sanity bounds on feature counts; a big swing means the upstream changed shape and needs a human look.
FAA_EXPECTED = {
    "faa_class_airspace": (150, 350),
    "faa_uasfm": (9000, 18000),
    "faa_nsufr": (30, 80),
    "faa_nsufr_part_time": (0, 50),
    "faa_sua": (5, 20),
    "faa_stadiums": (3, 15),
}
FAA_QUERY_BBOX = (-80.6, 39.7, -74.6, 42.3)

EXPECTED = {
    **FAA_EXPECTED,
    "game_lands": (300, 400),
    "state_parks": (100, 200),
    "state_forests": (300, 1500),
    "counties": (67, 67),
    "nps_boundaries": (15, 25),
    # 1808 tracts on the first live fetch (2026-12-03), +/-30%.
    "nps_tracts": (1265, 2350),
}

# Trim cross-border NPS and FAA polygons before validation.
CLIP_TO_PA = {"nps_boundaries", "nps_tracts"} | (FAA_EXPECTED.keys() - {"faa_stadiums"})


def airac_dates(day: dt.date) -> dict[str, str]:
    epoch = dt.date(2024, 1, 25)
    cycle = dt.timedelta(days=28)
    effective = day - (day - epoch) % cycle
    return {"airac_effective": effective.isoformat(), "airac_next": (effective + cycle).isoformat()}


def clip_to_pa(feature: dict) -> dict | None:
    """Clip one feature's geometry to normalize.PA_BBOX; return None if nothing remains."""
    geom_json = feature.get("geometry")
    if not geom_json:
        return None
    geom = shape(geom_json)
    if not geom.is_valid:
        geom = make_valid(geom)
    clipped = clip_by_rect(geom, *PA_BBOX)
    if clipped.is_empty:
        return None
    return {**feature, "geometry": mapping(clipped)}


# Outline simplification tolerance: 1e-5 degrees is about 1 m, far finer than the sources' accuracy and the
# 50 m boundary buffer, and it cuts the FAA airspace layer from ~11 MB to ~2 MB.
SIMPLIFY_DEG = 0.00001


def simplify_geometry(geometry: dict) -> dict:
    """Simplify polygon outlines by about 1 m, keeping them valid. Points pass through unchanged."""
    if geometry["type"] not in ("Polygon", "MultiPolygon"):
        return geometry
    g = shape(geometry).simplify(SIMPLIFY_DEG, preserve_topology=True)
    if not g.is_valid:
        g = make_valid(g)
    return mapping(g)


def _round(coords, nd=6):
    if isinstance(coords, (int, float)):
        return round(coords, nd)
    return [_round(c, nd) for c in coords]


def _iso(ms: int | None) -> str | None:
    return dt.datetime.fromtimestamp(ms / 1000, dt.UTC).date().isoformat() if ms else None


def _feature_date(value) -> str | None:
    """ArcGIS date fields arrive as epoch ms or, from some MapServers, as 'YYYY.MM.DD HH:MM' text."""
    if isinstance(value, (int, float)) and value > 0:
        return _iso(int(value))
    if isinstance(value, str) and len(value) >= 10:
        return value[:10].replace(".", "-").replace("/", "-")
    return None


def build_layer(s, name: str, src: dict) -> dict:
    info = arcgis.layer_info(s, src["url"])
    raw = arcgis.fetch_features(
        s, src["url"], src.get("where", "1=1"), src["out_fields"],
        envelope=FAA_QUERY_BBOX if name in FAA_EXPECTED else None,
    )
    out, repaired, dropped = [], 0, 0
    for f in raw:
        if name in CLIP_TO_PA:
            f = clip_to_pa(f)
            if f is None:
                dropped += 1
                continue
        clean, notes = normalize_feature(f, src["out_fields"], point=name == "faa_stadiums")
        repaired += "repaired" in notes
        if clean is None:
            dropped += 1
            continue
        if name == "faa_uasfm":
            # Unused airport slots are empty strings and nulls in the service.
            props = clean["properties"]
            clean["properties"] = {k: v for k, v in props.items() if v is not None and v != ""}
        clean["geometry"] = simplify_geometry(clean["geometry"])
        clean["geometry"]["coordinates"] = _round(clean["geometry"]["coordinates"])
        clean["bbox"] = _round(clean["bbox"])
        out.append(clean)
    lo, hi = EXPECTED[name]
    check_layer(name, out, lo, hi)

    extra = {}
    if name == "faa_uasfm":
        dates = []
        for feature in out:
            value = feature["properties"].get("MAP_EFF")
            if value:
                dates.append(dt.datetime.strptime(value, "%m/%d/%Y").date().isoformat())
        extra["map_eff_max"] = max(dates, default=None)

    body = json.dumps({"type": "FeatureCollection", "features": out}, separators=(",", ":"))
    DIST.mkdir(parents=True, exist_ok=True)
    tmp = DIST / f".{name}.geojson.tmp"
    tmp.write_text(body)
    os.replace(tmp, DIST / f"{name}.geojson")

    edit = _iso(arcgis.upstream_edit_ms(info))
    if not edit and src.get("date_field"):
        dates = [d for f in raw if (d := _feature_date((f.get("properties") or {}).get(src["date_field"])))]
        edit = max(dates) if dates else None
    return {
        **extra,
        "file": f"{name}.geojson",
        "features": len(out),
        "repaired": repaired,
        "dropped_empty": dropped,
        "bytes": len(body),
        "sha256": hashlib.sha256(body.encode()).hexdigest(),
        "upstream_last_edit": edit,  # None: the agency publishes no edit date
        "fetched_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        **{k: src[k] for k in ("title", "agency", "dataset", "url", "landing_page", "attribution", "license") if k in src},
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--phase", type=int, default=1, help="build every layer up to this phase that has a builder")
    ap.add_argument("--only", default="", help="comma-separated layer names")
    args = ap.parse_args(argv)

    sources = json.loads(SOURCES.read_text())["layers"]
    wanted = [n for n, src in sources.items() if src["phase"] <= args.phase and n in EXPECTED]
    if args.only:
        wanted = [n for n in args.only.split(",") if n in sources]

    manifest_path = DIST / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"layers": {}}
    cycle = airac_dates(dt.datetime.now(dt.UTC).date())
    s = arcgis.session()
    for name in wanted:
        print(f"[{name}] fetching {sources[name]['url']}", file=sys.stderr)
        manifest["layers"][name] = build_layer(s, name, sources[name])
        m = manifest["layers"][name]
        if name in FAA_EXPECTED:
            m.update(cycle)
            manifest.update(cycle)
        print(f"[{name}] {m['features']} features, {m['repaired']} repaired, {m['bytes']/1e6:.1f} MB, upstream edit {m['upstream_last_edit']}", file=sys.stderr)
    manifest["built_at"] = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
