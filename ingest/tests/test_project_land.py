import json

from shapely.geometry import box, mapping, shape

from pennfly_ingest import build


def polygon(properties, west=-78, east=-77):
    return {"geometry": mapping(box(west, 40, east, 41)), "properties": properties}


def test_project_layers_filter_clip_and_preserve_fields(monkeypatch, tmp_path):
    sources = json.loads(build.SOURCES.read_text())["layers"]
    rows = {
        "usace_sites": [
            polygon({"FEATURENAME": " Test Lake\r\n", "FEATUREDESCRIPTION": " Reservoir ", "ORG_CODE": "NAP"},
                    west=build.PA_BBOX[0] - 1),
            *(polygon({"FEATUREDESCRIPTION": description}) for description in
              ["RADIO tower", "Communication Building", "warehouse", "FUSRAP Disposal area"]),
        ],
        "usace_fee_parcels": [
            polygon({"PROPERTYIDCODE": "LOCK-1", "FEATURENAME": "A", "ORG_CODE": "LRP", "RPINTEREST": "F"}),
            polygon({"RPINTEREST": "E"}),
            polygon({"RPINTEREST": "LE"}),
        ],
        "local_parks": [polygon({"PARK_NAME": "Playground", "PARK_TYPE": "Neighborhood Parks",
                                 "PREMISE_MUNICIPALITY": "Test Borough", "URL": "https://example.org"})],
    }

    def fetch(session, url, where, fields, *, envelope):
        name = next(name for name in rows if sources[name]["url"] == url)
        assert envelope == (None if name == "local_parks" else build.PA_BBOX)
        assert where == ("RPINTEREST = 'F'" if name == "usace_fee_parcels" else "1=1")
        expected = sources[name]["out_fields"]
        assert fields == ([*expected, "RPINTEREST"] if name == "usace_fee_parcels" else expected)
        return rows[name]

    monkeypatch.setattr(build.arcgis, "layer_info", lambda *args: {})
    monkeypatch.setattr(build.arcgis, "fetch_features", fetch)
    monkeypatch.setattr(build, "DIST", tmp_path)
    for name in rows:
        monkeypatch.setitem(build.EXPECTED, name, (1, 1))
        manifest = build.build_layer(None, name, sources[name])
        assert manifest["features"] == 1

    def feature(name):
        return json.loads((tmp_path / f"{name}.geojson").read_text())["features"][0]

    site = feature("usace_sites")
    assert site["properties"] == {"FEATURENAME": "Test Lake", "FEATUREDESCRIPTION": "Reservoir", "ORG_CODE": "NAP"}
    assert site["bbox"][0] == build.PA_BBOX[0]
    assert feature("usace_fee_parcels")["properties"] == {
        "PROPERTYIDCODE": "LOCK-1", "FEATURENAME": "A", "ORG_CODE": "LRP",
    }
    assert feature("local_parks")["properties"] == rows["local_parks"][0]["properties"]


def test_fee_dissolve_groups_by_district_and_project():
    def parcel(code, district, west, east):
        return polygon({"PROPERTYIDCODE": code, "ORG_CODE": district}, west, east)

    dissolved, separate = build.dissolve_fee_parcels([
        parcel("LOCK-1", "LRP", -78, -77.5),
        parcel("LOCK-2", "LRP", -77.75, -77),
        parcel("LOCK-3", "NAB", -78, -77.5),
    ])
    assert dissolved["properties"] == {"project_code": "LOCK", "ORG_CODE": "LRP"}
    assert shape(dissolved["geometry"]).equals(box(-78, 40, -77, 41))
    assert separate["properties"]["PROPERTYIDCODE"] == "LOCK-3"
