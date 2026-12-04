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
from collections import defaultdict
from pathlib import Path

from shapely import clip_by_rect, make_valid, unary_union
from shapely.geometry import mapping, shape

from . import arcgis, corps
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
    "usace_sites": (35, 80),
    "usace_fee_parcels": (2000, 5000),
    "usace_padus": (3, 15),
    "usace_structures": (15, 80),
    "local_parks": (5000, 8000),
}

USACE_LAYERS = {"usace_sites", "usace_fee_parcels", "usace_padus", "usace_structures"}
STRUCTURE_PROJECT_LAYERS = ("usace_sites", "usace_padus", "usace_fee_parcels")
# Last good Overpass answer (ODbL, © OpenStreetMap contributors). Used when Overpass is down so the weekly build
# never drops the locks and dams; refreshed on every successful fetch.
STRUCTURE_SNAPSHOT = REPO / "data" / "snapshots" / "osm_corps_structure_ways.json"
# Trim cross-border polygons before validation.
CLIP_TO_PA = USACE_LAYERS | {"nps_boundaries", "nps_tracts"} | (FAA_EXPECTED.keys() - {"faa_stadiums"})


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


def collection_json(features: list[dict]) -> str:
    return json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":"))


def dissolve_fee_parcels(features: list[dict]) -> list[dict]:
    groups = defaultdict(list)
    out = []
    for feature in features:
        props = feature["properties"]
        code = (props["PROPERTYIDCODE"] or "").partition("-")[0]
        if code:
            groups[props["ORG_CODE"], code].append(feature)
        else:
            out.append(feature)
    for (district, code), parcels in groups.items():
        if len(parcels) == 1:
            out.extend(parcels)
            continue
        geometry = unary_union([make_valid(shape(f["geometry"])) for f in parcels])
        props = {"ORG_CODE": district, "project_code": code}
        feature, _ = normalize_feature({"geometry": mapping(geometry), "properties": props}, list(props))
        feature["geometry"]["coordinates"] = _round(feature["geometry"]["coordinates"])
        feature["bbox"] = _round(feature["bbox"])
        out.append(feature)
    return out


def build_layer(s, name: str, src: dict) -> dict:
    fields = src["out_fields"]
    if name == "usace_structures":
        projects = [
            json.loads((DIST / f"{layer}.geojson").read_text())["features"]
            for layer in STRUCTURE_PROJECT_LAYERS
        ]
        info = {}
        try:
            ways = corps.fetch_structure_ways(s, src["url"])
        except Exception as error:  # noqa: BLE001 - any Overpass failure falls back to the snapshot
            if not STRUCTURE_SNAPSHOT.exists():
                raise
            print(f"[{name}] Overpass failed ({error}); using snapshot {STRUCTURE_SNAPSHOT.name}", file=sys.stderr)
            snapshot = json.loads(STRUCTURE_SNAPSHOT.read_text())
            ways, info = snapshot["ways"], {"snapshot_fetched_at": snapshot["fetched_at"]}
        raw = corps.structure_zones(ways, *projects)
        if "snapshot_fetched_at" not in info:
            kept = {i for zone in raw for i in zone["properties"]["osm_ids"]}
            STRUCTURE_SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
            STRUCTURE_SNAPSHOT.write_text(json.dumps({
                "license": "ODbL 1.0, (c) OpenStreetMap contributors",
                "fetched_at": dt.datetime.now(dt.UTC).date().isoformat(),
                "ways": [w for w in ways if w["id"] in kept],
            }, separators=(",", ":")))
    else:
        info = arcgis.layer_info(s, src["url"])
        query_fields = [*fields, "RPINTEREST"] if name == "usace_fee_parcels" else fields
        envelope = PA_BBOX if name in USACE_LAYERS else FAA_QUERY_BBOX if name in FAA_EXPECTED else None
        raw = arcgis.fetch_features(
            s, src["url"], src.get("where", "1=1"), query_fields, envelope=envelope,
        )
    out, repaired, dropped = [], 0, 0
    for f in raw:
        props = f.get("properties") or {}
        if name == "usace_sites" and any(
            word in (props.get("FEATUREDESCRIPTION") or "").casefold()
            for word in ("radio", "communication building", "warehouse", "disposal")
        ):
            continue
        if name == "usace_fee_parcels" and props.get("RPINTEREST") != "F":
            continue
        if name in CLIP_TO_PA:
            f = clip_to_pa(f)
            if f is None:
                dropped += 1
                continue
        clean, notes = normalize_feature(f, fields, point=name == "faa_stadiums")
        repaired += "repaired" in notes
        if clean is None:
            dropped += 1
            continue
        if name == "faa_uasfm":
            # Unused airport slots are empty strings and nulls in the service.
            props = clean["properties"]
            clean["properties"] = {k: v for k, v in props.items() if v is not None and v != ""}
        if name in USACE_LAYERS:
            clean["properties"] = {k: v.strip() if isinstance(v, str) else v for k, v in clean["properties"].items()}
        if name == "usace_padus":
            clean["properties"].update(corps.padus_project(clean["properties"]["Unit_Nm"]))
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
    if info.get("snapshot_fetched_at"):
        extra["from_snapshot"] = info["snapshot_fetched_at"]

    body = collection_json(out)
    if name == "usace_fee_parcels" and len(body) > 3_000_000:
        extra["features_before_dissolve"] = len(out)
        out = dissolve_fee_parcels(out)
        body = collection_json(out)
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

    if "usace_structures" in wanted:
        # Reuse project layers from dist if building just the structures, and build any missing ones first.
        for layer in STRUCTURE_PROJECT_LAYERS:
            if layer in wanted:
                wanted.remove(layer)
            elif (DIST / f"{layer}.geojson").exists():
                continue
            wanted.insert(wanted.index("usace_structures"), layer)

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
