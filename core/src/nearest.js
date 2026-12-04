import { EARTH_RADIUS_M, pointDistanceM } from './geo.js';
import { checkPoint } from './query.js';
import { VERDICT } from './rules.js';

const RAD = Math.PI / 180;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function nearestAlternative(index, { lat, lon }, { stepM = 100, maxM = 10_000, now = Date.now() } = {}) {
  if (![lat, lon].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new RangeError('Expected valid latitude and longitude.');
  }
  if (!Number.isFinite(stepM) || stepM <= 0 || !Number.isFinite(maxM) || maxM < 0) {
    throw new RangeError('Expected a positive stepM and a nonnegative maxM.');
  }

  const found = { ok: null, not_restricted: null, searched_m: 0, step_m: stepM };
  const sinLat = Math.sin(lat * RAD);
  const cosLat = Math.cos(lat * RAD);
  const options = { now };
  for (let ring = 1; found.searched_m < maxM && !found.ok; ring++) {
    const radius = Math.min(ring * stepM, maxM);
    found.searched_m = radius;
    const angle = radius / EARTH_RADIUS_M;
    const sinAngle = Math.sin(angle);
    const cosAngle = Math.cos(angle);
    const count = Math.ceil(2 * Math.PI * radius / stepM);
    let ringOK = null;
    let ringNotRestricted = null;
    for (let i = 0; i < count; i++) {
      const bearing_deg = i * 360 / count;
      const bearing = bearing_deg * RAD;
      const y = Math.asin(sinLat * cosAngle + cosLat * sinAngle * Math.cos(bearing));
      const x = lon + Math.atan2(Math.sin(bearing) * sinAngle * cosLat, cosAngle - sinLat * Math.sin(y)) / RAD;
      const point = { lat: y / RAD, lon: x > 180 ? x - 360 : x < -180 ? x + 360 : x };
      const result = checkPoint(point, index, options);
      if (result.label === 'Outside Pennsylvania' || result.verdict === VERDICT.RESTRICTED) continue;

      const candidate = {
        ...point, distance_m: pointDistanceM(lon, lat, point.lon, point.lat), bearing_deg,
        compass: COMPASS[Math.round(bearing_deg / 45) % COMPASS.length], result,
      };
      if (result.verdict === VERDICT.OK && (!ringOK || candidate.distance_m < ringOK.distance_m)) {
        ringOK = candidate;
      }
      if (!found.not_restricted && (!ringNotRestricted || candidate.distance_m < ringNotRestricted.distance_m)) {
        ringNotRestricted = candidate;
      }
    }
    found.ok = ringOK;
    found.not_restricted ??= ringNotRestricted;
  }
  return found;
}

export function alternativeDistance({ distance_m, compass }) {
  const distance = distance_m >= 1000 ? `${(distance_m / 1000).toFixed(1)} km` : `${Math.round(distance_m)} m`;
  return `${distance} ${compass}`;
}
