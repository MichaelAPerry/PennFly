// Planar geometry on WGS84 lon/lat. Good to well under a metre at Pennsylvania's scale,
// which is far finer than the source boundaries themselves.

/** Ray-casting test for one linear ring ([[lon, lat], ...]). Points exactly on an edge may fall either way. */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if (yi > lat !== yj > lat) {
      const xi = ring[i][0];
      const xj = ring[j][0];
      if (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Polygon = [outer, ...holes]. */
export function pointInPolygon(lon, lat, polygon) {
  if (!pointInRing(lon, lat, polygon[0])) return false;
  for (let h = 1; h < polygon.length; h++) if (pointInRing(lon, lat, polygon[h])) return false;
  return true;
}

export function pointInGeometry(lon, lat, geometry) {
  if (geometry.type === 'Polygon') return pointInPolygon(lon, lat, geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.some((p) => pointInPolygon(lon, lat, p));
  return false;
}

const M_PER_DEG_LAT = 111_320;

/** Local metres-per-degree scale, used to measure short distances near a point. */
function scale(lat) {
  return { kx: M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180), ky: M_PER_DEG_LAT };
}

/** Shortest distance in metres from the point to any boundary edge of the geometry. */
export function distanceToBoundaryM(lon, lat, geometry) {
  const { kx, ky } = scale(lat);
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let best = Infinity;
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = (ring[j][0] - lon) * kx, ay = (ring[j][1] - lat) * ky;
        const bx = (ring[i][0] - lon) * kx, by = (ring[i][1] - lat) * ky;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const px = ax + t * dx, py = ay + t * dy;
        const d = Math.hypot(px, py);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

export function bboxPaddingDegrees(lat, metres) {
  const { kx, ky } = scale(lat);
  return [metres / kx, metres / ky];
}

/** bbox = [minLon, minLat, maxLon, maxLat], grown by `padM` metres. */
export function inBbox(lon, lat, bbox, padM = 0) {
  const [px, py] = bboxPaddingDegrees(lat, padM);
  return lon >= bbox[0] - px && lon <= bbox[2] + px && lat >= bbox[1] - py && lat <= bbox[3] + py;
}

export const EARTH_RADIUS_M = 6_371_008.8;

export function pointDistanceM(lon, lat, otherLon, otherLat) {
  const radians = Math.PI / 180;
  const a = Math.sin((otherLat - lat) * radians / 2) ** 2 +
    Math.cos(lat * radians) * Math.cos(otherLat * radians) * Math.sin((otherLon - lon) * radians / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function bboxOf(geometry) {
  if (geometry.type === 'Point') {
    const [lon, lat] = geometry.coordinates;
    return [lon, lat, lon, lat];
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polys) for (const ring of poly) for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}
