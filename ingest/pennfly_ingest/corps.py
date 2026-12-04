"""Supplement Civil Works land with PAD-US projects and OSM lock and dam outlines."""

from __future__ import annotations

import re
import time
from collections import defaultdict

from pyproj import Transformer
from shapely import transform, unary_union
from shapely.geometry import LineString, mapping, shape

from .normalize import PA_BBOX

PADUS_PROJECTS = {
    "raystown": ("Raystown Lake", "NAB"),
    "beltzville": ("Beltzville Lake", "NAP"),
    "blue marsh": ("Blue Marsh Lake", "NAP"),
    "francis e. walter": ("Francis E. Walter Dam", "NAP"),
    "prompton": ("Prompton Lake", "NAP"),
}
CORPS_OPERATOR = re.compile(r"corps of engineers|usace", re.I)
OVERPASS_USER_AGENT = "PennFly/0.1 (open-source drone map; https://github.com/MichaelAPerry/PennFly)"
RETRY_STATUSES = {429, 502, 504}

# UTM 18N provides metre units with low distortion across Pennsylvania.
TO_METRES = Transformer.from_crs(4326, 32618, always_xy=True).transform
TO_WGS84 = Transformer.from_crs(32618, 4326, always_xy=True).transform


def padus_project(unit_name: str | None) -> dict:
    key = (unit_name or "").casefold().removesuffix(" recreation area")
    name, district = PADUS_PROJECTS.get(key, (unit_name, None))
    return {"name": name, "ORG_CODE": district}


def fetch_structure_ways(session, url: str) -> list[dict]:
    west, south, east, north = PA_BBOX
    lats = [south, (south + north) / 2, north]
    lons = [west, west + (east - west) / 3, east - (east - west) / 3, east]
    ways = {}
    for s, n in zip(lats, lats[1:]):
        for w, e in zip(lons, lons[1:]):
            bbox = f"{s:.7f},{w:.7f},{n:.7f},{e:.7f}"
            query = (
                f'[out:json][timeout:90];(way["waterway"~"^(dam|weir|lock_gate)$"]({bbox});'
                f'way["lock"="yes"]({bbox}););out tags geom;'
            )
            if s != south or w != west:
                time.sleep(1)
            for attempt in range(6):
                response = session.post(
                    url, data={"data": query}, headers={"User-Agent": OVERPASS_USER_AGENT}, timeout=120,
                )
                if response.status_code not in RETRY_STATUSES or attempt == 5:
                    response.raise_for_status()
                    break
                time.sleep(2**attempt)
            data = response.json()
            if data.get("remark"):
                raise RuntimeError(f"Overpass tile {bbox}: {data['remark']}")
            for element in data["elements"]:
                ways[element["id"]] = element
    return list(ways.values())


SELECT_M = 100    # a Corps dam sits on, or right beside, Corps land
LOCK_SELECT_M = 250  # lock chambers can sit off the mapped bank parcels (Allegheny L&D 5 and 8: 124-162 m)
# OSM ways that touch Corps land but are not Corps structures, checked by hand.
NOT_CORPS = {
    617471737: "Lake Lynn Dam: private hydroelectric dam on the Cheat River (touches a Corps flowage parcel)",
}
NAME_M = 3000     # name it after the nearest named Corps project within this distance


def _projects(features: list[dict], *, lake_or_lock_only: bool) -> list[tuple]:
    out = []
    for feature in features:
        props = feature["properties"]
        if lake_or_lock_only:
            description = (props.get("FEATUREDESCRIPTION") or "").casefold()
            if not any(word in description for word in ("lock", "dam", "reservoir")):
                continue
        name = props.get("name") or props.get("FEATURENAME")
        out.append((name, props.get("ORG_CODE"), transform(shape(feature["geometry"]), TO_METRES, interleaved=False)))
    return out


def structure_zones(ways: list[dict], sites: list[dict], padus: list[dict], parcels: list[dict] | None = None) -> list[dict]:
    """Group OSM dam/lock ways that belong to Corps projects into buffered zones.

    A way is kept when it lies within SELECT_M of Corps land (a lock/dam/reservoir site, a PAD-US Corps unit or a
    fee-owned parcel) or carries a Corps operator tag, and is not tagged with some other operator. A 1.5 km
    proximity rule picked up power-plant ash ponds, mine slurry dams and a private hydro dam (2026-12-04 review).
    """
    named = _projects(sites, lake_or_lock_only=True) + _projects(padus, lake_or_lock_only=False)
    land = named + _projects(parcels or [], lake_or_lock_only=False)

    groups = defaultdict(list)
    for way in ways:
        coords = [(point["lon"], point["lat"]) for point in way.get("geometry", [])]
        if len(set(coords)) < 2:
            continue
        tags = way.get("tags", {})
        operator = tags.get("operator", "")
        corps_operator = bool(CORPS_OPERATOR.search(operator))
        if operator and not corps_operator:
            continue
        if way["id"] in NOT_CORPS:
            continue
        lock = tags.get("lock") == "yes" or tags.get("waterway") == "lock_gate"
        line = transform(LineString(coords), TO_METRES, interleaved=False)
        reach = LOCK_SELECT_M if lock else SELECT_M
        on_corps_land = any(line.distance(geometry) <= reach for _, _, geometry in land)
        if not (on_corps_land or corps_operator):
            continue
        nearby = [project for project in named if project[0] and line.distance(project[2]) <= NAME_M]
        # "Point Marion Dam" sits closer to the mapped Grays Landing land than to Point Marion's: trust the way's
        # own name when it contains a nearby project's name.
        own = (tags.get("name") or "").casefold()
        by_name = [project for project in nearby if project[0].casefold() in own]
        nearest = min(by_name or nearby, key=lambda project: line.distance(project[2]), default=None)
        if nearest is not None:
            name, district = nearest[:2]
        else:
            name, district = tags.get("name") or f"Corps structure (OSM way {way['id']})", None
        buffer_m = 152 if district == "NAB" and not lock else 30
        groups[name, district].append((way["id"], lock, buffer_m, line.buffer(buffer_m)))

    zones = []
    for (name, district), members in groups.items():
        area = unary_union([buffered for _, _, _, buffered in members])
        geometry = transform(area, TO_WGS84, interleaved=False)
        zones.append({
            "type": "Feature",
            "geometry": mapping(geometry),
            "properties": {
                "name": name,
                "ORG_CODE": district,
                "kind": "lock and dam" if any(lock for _, lock, _, _ in members) else "dam",
                "osm_ids": sorted(way_id for way_id, _, _, _ in members),
                "buffer_m": max(buffer_m for _, _, buffer_m, _ in members),
            },
        })
    return zones
