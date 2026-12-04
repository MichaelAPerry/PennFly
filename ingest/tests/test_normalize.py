import pytest
from shapely.geometry import shape

from pennfly_ingest.normalize import ValidationError, check_layer, normalize_feature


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
