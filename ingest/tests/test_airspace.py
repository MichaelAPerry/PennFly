from datetime import date

import pytest

from pennfly_ingest import arcgis
from pennfly_ingest.build import FAA_QUERY_BBOX, airac_dates
from pennfly_ingest.normalize import ValidationError, normalize_feature


@pytest.mark.parametrize("day,effective,next_date", [
    ("2024-01-24", "2023-12-28", "2024-01-25"),
    ("2024-01-25", "2024-01-25", "2024-02-22"),
    ("2026-12-03", "2026-11-26", "2026-12-24"),
    ("2026-12-24", "2026-12-24", "2027-01-21"),
])
def test_airac_dates(day, effective, next_date):
    assert airac_dates(date.fromisoformat(day)) == {
        "airac_effective": effective, "airac_next": next_date,
    }


def test_stadium_point_uses_geometry_and_checks_pa_bounds():
    feature = {
        "geometry": {"type": "Point", "coordinates": [-77, 40]},
        "properties": {"NAME": "Test Stadium", "LATITUDE": "ignored"},
    }
    clean, notes = normalize_feature(feature, ["NAME"], point=True)
    assert notes == []
    assert clean["geometry"] == {"type": "Point", "coordinates": (-77.0, 40.0)}
    assert clean["bbox"] == [-77, 40, -77, 40]
    assert clean["properties"] == {"NAME": "Test Stadium"}
    assert normalize_feature(feature, ["NAME"])[0] is None
    feature["geometry"]["coordinates"] = [0, 0]
    with pytest.raises(ValidationError, match="outside PA bbox"):
        normalize_feature(feature, ["NAME"], point=True)


def test_empty_spatial_query(monkeypatch):
    def get(session, url, params):
        assert params == {
            "where": "1=1", "returnIdsOnly": "true",
            "geometry": "-80.6,39.7,-74.6,42.3",
            "geometryType": "esriGeometryEnvelope", "inSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
        }
        return {"objectIds": []}

    monkeypatch.setattr(arcgis, "_get", get)
    assert arcgis.fetch_features(None, "test", "1=1", [], envelope=FAA_QUERY_BBOX) == []
