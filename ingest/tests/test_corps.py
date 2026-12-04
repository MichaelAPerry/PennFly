import json
from pathlib import Path

import pytest
from shapely.geometry import Point, box, mapping, shape
from shapely import transform

from pennfly_ingest import build, corps

SAMPLES = Path(__file__).resolve().parent / "fixtures"


def sample(name):
    path = SAMPLES / name
    if not path.exists():
        pytest.skip(f"offline sample unavailable: {name}")
    return json.loads(path.read_text())


def site(geometry, name="Test Project", district="LRP", description="Lock and Dam"):
    return {
        "geometry": mapping(geometry),
        "properties": {"FEATURENAME": name, "ORG_CODE": district, "FEATUREDESCRIPTION": description},
    }


def test_allegheny_lock_and_dam_3_group_and_cover_reported_points():
    ways = [
        way for way in sample("osm_dams_locks_western_pa.overpass.json")["elements"]
        if way.get("tags", {}).get("name") in {"Dam No. 3", "Lock Canal No. 3"}
    ]
    projects = [site(box(-79.8156, 40.5358, -79.8151, 40.5360), "Allegheny River Lock & Dam 3")]
    zone, = corps.structure_zones(ways, projects, [])
    assert zone["properties"] == {
        "name": "Allegheny River Lock & Dam 3", "ORG_CODE": "LRP", "kind": "lock and dam",
        "osm_ids": [156579744, 163845731], "buffer_m": 30,
    }
    geometry = shape(zone["geometry"])
    assert geometry.covers(Point(-79.8154, 40.5361))
    assert geometry.covers(Point(-79.8153, 40.5382))

    # The lock canal has no operator tag, while the dam has an explicit Corps operator.
    operator_only, = corps.structure_zones(ways, [site(box(-80, 41, -79.99, 41.01))], [])
    assert operator_only["properties"]["osm_ids"] == [156579744]
    # The only project is ~100 km away: too far to name the dam after it.
    assert operator_only["properties"]["name"] == "Dam No. 3"
    non_project = site(box(-79.8156, 40.5358, -79.8151, 40.5360), description="Office")
    operator_only, = corps.structure_zones(ways, [non_project], [])
    assert operator_only["properties"]["osm_ids"] == [156579744]
    assert operator_only["properties"]["name"] == "Dam No. 3"


@pytest.mark.parametrize("district,inside,outside", [("LRP", 25, 40), ("NAB", 140, 160)])
def test_dam_and_lock_buffers(district, inside, outside):
    x, y = corps.TO_METRES(-77, 41)
    dam, lock = [
        {
            "id": i,
            "tags": tags,
            "geometry": [
                dict(zip(("lon", "lat"), corps.TO_WGS84(x + offset, y + dy)))
                for dy in (-100, 100)
            ],
        }
        for i, tags, offset in [(1, {"waterway": "dam"}, 0), (2, {"waterway": "lock_gate"}, 400)]
    ]
    project = site(transform(box(x - 50, y - 200, x + 450, y + 200), corps.TO_WGS84, interleaved=False), district=district)
    zone, = corps.structure_zones([dam, lock], [project], [])
    assert zone["properties"]["buffer_m"] == (152 if district == "NAB" else 30)
    geometry = shape(zone["geometry"])
    for distance, covered in [(inside, True), (outside, False), (425, True), (440, False)]:
        assert geometry.covers(Point(*corps.TO_WGS84(x + distance, y))) == covered


def test_padus_sample_builds_with_names_districts_and_dates(monkeypatch, tmp_path):
    features = sample("padus_usace_pa.geojson")["features"]
    info = sample("padus_federal_fee.layer.json")
    source = json.loads(build.SOURCES.read_text())["layers"]["usace_padus"]

    def fetch(session, url, where, fields, *, envelope):
        assert where == "Mang_Name = 'USACE' AND State_Nm = 'PA'"
        assert fields == ["Unit_Nm", "Src_Date"]
        assert envelope == build.PA_BBOX
        return features

    monkeypatch.setattr(build.arcgis, "layer_info", lambda *_: info)
    monkeypatch.setattr(build.arcgis, "fetch_features", fetch)
    monkeypatch.setattr(build, "DIST", tmp_path)
    manifest = build.build_layer(None, "usace_padus", source)
    assert manifest["features"] == 5
    output = json.loads((tmp_path / manifest["file"]).read_text())["features"]
    assert {f["properties"]["name"]: f["properties"]["ORG_CODE"] for f in output} == {
        "Raystown Lake": "NAB", "Beltzville Lake": "NAP", "Blue Marsh Lake": "NAP",
        "Francis E. Walter Dam": "NAP", "Prompton Lake": "NAP",
    }
    assert all(f["properties"]["Unit_Nm"] and f["properties"]["Src_Date"] for f in output)
    assert corps.padus_project("Other Recreation Area") == {"name": "Other Recreation Area", "ORG_CODE": None}

    # The PAD-US polygon can match an untagged structure even with no Civil Works polygon.
    raystown = next(f for f in output if f["properties"]["name"] == "Raystown Lake")
    point = shape(raystown["geometry"]).representative_point()
    way = {"id": 1, "tags": {"waterway": "dam"}, "geometry": [
        {"lon": point.x, "lat": point.y}, {"lon": point.x + 0.00001, "lat": point.y},
    ]}
    zone, = corps.structure_zones([way], [], output)
    assert zone["properties"]["name"] == "Raystown Lake"
    assert zone["properties"]["buffer_m"] == 152


def test_overpass_tiles_retries_and_deduplicates(monkeypatch):
    from requests import Response

    calls = []
    pauses = []

    class Session:
        def post(self, url, *, data, headers, timeout):
            assert headers["User-Agent"] == corps.OVERPASS_USER_AGENT
            assert 'way["waterway"~"^(dam|weir|lock_gate)$"]' in data["data"]
            assert 'way["lock"="yes"]' in data["data"]
            calls.append(data["data"])
            response = Response()
            response.status_code = [429, 502, 504][len(calls) - 1] if len(calls) <= 3 else 200
            response._content = b'{"elements":[{"id":1}]}'
            return response

    monkeypatch.setattr(corps.time, "sleep", pauses.append)
    assert corps.fetch_structure_ways(Session(), "https://example.org") == [{"id": 1}]
    assert len(set(calls)) == 6
    assert calls[:4] == [calls[0]] * 4
    assert pauses == [1, 2, 4, 1, 1, 1, 1, 1]


def _way(way_id, tags, coords):
    return {"id": way_id, "tags": tags, "geometry": [{"lon": x, "lat": y} for x, y in coords]}


def test_other_operators_excluded_and_lock_reach():
    x, y = corps.TO_METRES(-77, 41)
    project = site(transform(box(x - 50, y - 50, x + 50, y + 50), corps.TO_WGS84, interleaved=False))
    at = lambda dx: [corps.TO_WGS84(x + dx, y - 20), corps.TO_WGS84(x + dx, y + 20)]
    ways = [
        _way(1, {"waterway": "dam"}, at(0)),                                     # on Corps land: kept
        _way(2, {"waterway": "dam", "operator": "Duquesne Light"}, at(0)),         # other operator: dropped
        _way(3, {"waterway": "dam"}, at(250)),                                     # dam 200 m off Corps land: dropped
        _way(4, {"waterway": "canal", "lock": "yes"}, at(250)),                    # lock 200 m off: kept
        _way(5, {"waterway": "canal", "lock": "yes"}, at(400)),                    # lock 350 m off: dropped
        _way(617471737, {"waterway": "dam", "name": "Lake Lynn Dam"}, at(0)),      # hand-checked non-Corps
    ]
    zone, = corps.structure_zones(ways, [project], [])
    assert zone["properties"]["osm_ids"] == [1, 4]
    assert zone["properties"]["kind"] == "lock and dam"
