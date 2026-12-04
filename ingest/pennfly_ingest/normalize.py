"""Geometry normalization and validation. Pure functions, unit-tested without the network."""

from __future__ import annotations

from shapely import make_valid
from shapely.geometry import MultiPolygon, Point, Polygon, mapping, shape
from shapely.geometry.base import BaseGeometry

# Pennsylvania's extent in WGS84 with a small margin. Anything outside means a CRS mix-up.
PA_BBOX = (-80.75, 39.6, -74.55, 42.35)


class ValidationError(ValueError):
    pass


def polygonal(geom: BaseGeometry) -> MultiPolygon | None:
    """Keep only the polygon parts of a geometry (make_valid can emit lines/points)."""
    if geom.is_empty:
        return None
    if isinstance(geom, Polygon):
        return MultiPolygon([geom])
    if isinstance(geom, MultiPolygon):
        return geom
    parts = [g for g in getattr(geom, "geoms", []) if isinstance(g, (Polygon, MultiPolygon))]
    polys: list[Polygon] = []
    for p in parts:
        polys.extend(p.geoms if isinstance(p, MultiPolygon) else [p])
    return MultiPolygon(polys) if polys else None


def in_pa(geom: BaseGeometry) -> bool:
    minx, miny, maxx, maxy = geom.bounds
    x0, y0, x1, y1 = PA_BBOX
    return minx >= x0 and miny >= y0 and maxx <= x1 and maxy <= y1


def normalize_feature(feature: dict, keep: list[str], *, point: bool = False) -> tuple[dict | None, list[str]]:
    """Return (clean feature or None, notes). Repairs invalid rings; drops empty geometry."""
    notes: list[str] = []
    geom_json = feature.get("geometry")
    if not geom_json:
        return None, ["no geometry"]
    geom = shape(geom_json)
    if not geom.is_valid:
        geom = make_valid(geom)
        notes.append("repaired")
    clean_geom = (geom if isinstance(geom, Point) else None) if point else polygonal(geom)
    if clean_geom is None or clean_geom.is_empty:
        return None, notes + ["empty after repair"]
    if not in_pa(clean_geom):
        raise ValidationError(f"feature outside PA bbox {clean_geom.bounds}: CRS problem? props={feature.get('properties')}")
    props = feature.get("properties") or {}
    clean = {k: props.get(k) for k in keep}
    return {"type": "Feature", "properties": clean, "geometry": mapping(clean_geom), "bbox": list(clean_geom.bounds)}, notes


def check_layer(name: str, features: list[dict], min_count: int, max_count: int | None = None) -> None:
    n = len(features)
    if n < min_count or (max_count is not None and n > max_count):
        raise ValidationError(f"{name}: {n} features, expected {min_count}..{max_count or 'any'}")
