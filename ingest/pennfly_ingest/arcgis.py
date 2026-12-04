"""Minimal ArcGIS REST client: layer metadata and full-layer GeoJSON export in WGS84."""

from __future__ import annotations

import time

import requests

USER_AGENT = "PennFly-ingest/0.1 (open-source PA drone launch-legality map)"
CHUNK = 200  # object ids per query; well under every server's maxRecordCount


class ArcGISError(RuntimeError):
    pass


def _get(session: requests.Session, url: str, params: dict, tries: int = 6) -> dict:
    params = {**params, "f": params.get("f", "json")}
    last: Exception | None = None
    for attempt in range(tries):
        try:
            # Queries go by POST: long objectIds/outFields lists overflow the GET URL limit (FAA answers 404).
            if url.endswith("/query"):
                r = session.post(url, data=params, timeout=120)
            else:
                r = session.get(url, params=params, timeout=120)
            r.raise_for_status()
            data = r.json()
            if isinstance(data, dict) and "error" in data:
                raise ArcGISError(f"{url}: {data['error']}")
            return data
        except (requests.RequestException, ValueError, ArcGISError) as exc:
            last = exc
            time.sleep(2**attempt)
    raise ArcGISError(f"giving up on {url} after {tries} tries: {last}")


def session() -> requests.Session:
    s = requests.Session()
    s.headers["User-Agent"] = USER_AGENT
    return s


def layer_info(s: requests.Session, url: str) -> dict:
    return _get(s, url, {})


def upstream_edit_ms(info: dict) -> int | None:
    """Best available 'data last changed' stamp from layer metadata, in epoch ms."""
    ei = info.get("editingInfo") or {}
    return ei.get("dataLastEditDate") or ei.get("lastEditDate")


def fetch_features(s: requests.Session, url: str, where: str, out_fields: list[str], *, envelope: tuple[float, float, float, float] | None = None) -> list[dict]:
    """Every feature matching `where`, as GeoJSON features in EPSG:4326.

    Pages by object id rather than resultOffset, because not every MapServer supports pagination.
    """
    filters = {"where": where}
    if envelope is not None:
        filters.update(
            geometry=",".join(map(str, envelope)),
            geometryType="esriGeometryEnvelope",
            inSR="4326",
            spatialRel="esriSpatialRelIntersects",
        )
    ids = _get(s, f"{url}/query", {**filters, "returnIdsOnly": "true"}).get("objectIds") or []
    ids.sort()
    features: list[dict] = []
    for i in range(0, len(ids), CHUNK):
        chunk = ids[i : i + CHUNK]
        data = _get(
            s,
            f"{url}/query",
            {
                "objectIds": ",".join(map(str, chunk)),
                "outFields": ",".join(out_fields),
                "outSR": "4326",
                "returnGeometry": "true",
                "geometryPrecision": "6",
                "f": "geojson",
            },
        )
        got = data.get("features") or []
        if len(got) != len(chunk):
            raise ArcGISError(f"{url}: asked for {len(chunk)} ids, got {len(got)}")
        features.extend(got)
    return features
