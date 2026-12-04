import pytest
from shapely.geometry import shape

from pennfly_ingest.build import clip_to_pa
from pennfly_ingest.normalize import PA_BBOX, ValidationError, check_layer, normalize_feature


def feat(coords, **props):
    return {"type": "Feature", "properties": props, "geometry": {"type": "Polygon", "coordinates": [coords]}}


def test_valid_polygon_becomes_multipolygon_with_bbox_and_only_kept_fields():
    f = feat([[-77, 40.5], [-76.9, 40.5], [-76.9, 40.6], [-77, 40.6], [-77, 40.5]], sgl=1, junk="x")
    out, notes = normalize_feature(f, ["sgl"])
    assert notes == []
    assert out["geometry"]["type"] == "MultiPolygon"
    assert out["properties"] == {"sgl": 1}
    assert out["bbox"] == [-77.0, 40.5, -76.9, 40.6]


def test_bowtie_is_repaired_into_valid_polygons():
    bowtie = [[-77, 40.5], [-76.9, 40.6], [-76.9, 40.5], [-77, 40.6], [-77, 40.5]]
    out, notes = normalize_feature(feat(bowtie), [])
    assert "repaired" in notes
    g = shape(out["geometry"])
    assert g.is_valid and len(g.geoms) == 2


def test_projected_coordinates_are_rejected_as_a_crs_problem():
    web_mercator = [[-8571000, 4930000], [-8570000, 4930000], [-8570000, 4931000], [-8571000, 4930000]]
    with pytest.raises(ValidationError, match="outside PA"):
        normalize_feature(feat(web_mercator), [])


def test_missing_geometry_is_dropped():
    out, notes = normalize_feature({"type": "Feature", "properties": {}, "geometry": None}, [])
    assert out is None and notes == ["no geometry"]


def test_count_check():
    check_layer("counties", [{}] * 67, 67, 67)
    with pytest.raises(ValidationError):
        check_layer("counties", [{}] * 66, 67, 67)


def test_clip_to_pa_drops_outside_geometry_and_trims_edge():
    outside = feat([[-70, 40.5], [-69.9, 40.5], [-69.9, 40.6], [-70, 40.6], [-70, 40.5]])
    assert clip_to_pa(outside) is None

    x1 = PA_BBOX[2]
    straddling = feat([[x1 - 0.1, 40.5], [x1 + 0.1, 40.5], [x1 + 0.1, 40.6], [x1 - 0.1, 40.6], [x1 - 0.1, 40.5]])
    out = clip_to_pa(straddling)
    assert out is not None
    g = shape(out["geometry"])
    assert g.bounds[0] >= PA_BBOX[0] and g.bounds[1] >= PA_BBOX[1]
    assert g.bounds[2] <= x1 and g.bounds[3] <= PA_BBOX[3]
    assert out["properties"] == {}


def test_simplify_geometry_keeps_shape_within_a_metre_and_passes_points():
    from shapely.geometry import Point
    from pennfly_ingest.build import simplify_geometry
    # A circle with 2,000 vertices, like the FAA's airspace arcs.
    circle = Point(-77.0, 40.5).buffer(0.05, quad_segs=500)
    out = shape(simplify_geometry({"type": "Polygon", "coordinates": [list(circle.exterior.coords)]}))
    assert out.is_valid
    assert len(out.exterior.coords) < len(circle.exterior.coords) / 3
    assert out.symmetric_difference(circle).area < circle.area * 0.001
    pt = {"type": "Point", "coordinates": [-77.0, 40.5]}
    assert simplify_geometry(pt) == pt
