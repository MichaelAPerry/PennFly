import { candidates } from './grid.js';
import { distanceToBoundaryM, inBbox, pointDistanceM, pointInGeometry } from './geo.js';
import { SOURCES, VERDICT } from './rules.js';
import { airspaceAssessment, REQUIRED_FAA_LAYERS } from './verdict.js';

export const STADIUM_RADIUS_M = 5556;
export const FAA_LAYERS = [
  'faa_class_airspace', 'faa_uasfm', 'faa_nsufr', 'faa_nsufr_part_time', 'faa_sua', 'faa_stadiums',
];
const CLASSES = ['B', 'C', 'D', 'E'];
const LINKS = Object.freeze({
  b4ufly: SOURCES.faa_b4ufly.url,
  laanc: SOURCES.faa_laanc.url,
  laanc_providers: 'https://www.faa.gov/uas/programs_partnerships/data_exchange',
  dronezone: 'https://faadronezone-access.faa.gov/',
  tfr: 'https://tfr.faa.gov/',
});

function surfaceFloor(p, max) {
  return p.LOWER_CODE === 'SFC' && p.LOWER_VAL != null && p.LOWER_VAL !== '' &&
    Number(p.LOWER_VAL) >= 0 && Number(p.LOWER_VAL) <= max;
}

function airportsIn(p) {
  const airports = [];
  for (let n = 1; n <= 5; n++) {
    const faaId = p[`APT${n}_FAAID`] || null;
    const icao = p[`APT${n}_ICAO`] || null;
    const name = p[`APT${n}_NAME`] || null;
    if (faaId || icao || name) airports.push({
      faaid: faaId, icao, name, laanc: Number(p[`APT${n}_LAANC`]) === 1,
    });
  }
  return airports;
}

function securityRule(p, layer, partTime, now) {
  const place = [...new Set([p.Base, p.Facility].filter(Boolean))].join(' / ') || 'National Security UAS Flight Restriction';
  const start = typeof p.ACTIVETIME === 'number' ? p.ACTIVETIME : Date.parse(p.ACTIVETIME);
  const end = typeof p.ENDTIME === 'number' ? p.ENDTIME : Date.parse(p.ENDTIME);
  const restricted = !partTime || (start <= now && now <= end);
  const dateLabel = value => Number.isFinite(value) ? new Date(value).toISOString() : 'unpublished';
  const schedule = partTime ? ` Published active times (UTC): ${dateLabel(start)} to ${dateLabel(end)}.` : '';
  return {
    id: 'faa.nsufr', layer, place, verdict: restricted ? VERDICT.RESTRICTED : VERDICT.CHECK,
    summary: `${place}: ${restricted
      ? 'the FAA prohibits drone flight here from the ground up to 400 feet above ground level, for all types and purposes of UAS flight.'
      : 'check this part-time FAA restriction before flying.'}${schedule}`,
    quote: 'Operations are prohibited from the ground up to 400 feet above ground level, and apply to all types and purposes of UAS flight operations.',
    alternative: [p.POC && `Point of contact: ${p.POC}`, p.ADVISENOTE].filter(Boolean).join(' ') || null,
    source: SOURCES.faa_nsufr,
  };
}

function controlledRule(classAtSurface, facility, laanc) {
  const airportNames = laanc?.airports.map(a => a.name || a.icao || a.faaid) || [];
  const names = [...new Set(airportNames.length ? airportNames : facility.names.length ? facility.names : facility.icao)];
  const airspace = classAtSurface ? `Class ${classAtSurface} airspace` : 'Controlled airspace';
  const place = names.length ? `${airspace} (${names.join(', ')})` : airspace;
  const autoApproval = laanc?.ceiling_ft > 0 && laanc.airports.some(a => a.laanc);
  let guidance = 'Request authorization through FAA DroneZone.';
  if (laanc?.ceiling_ft === 0) {
    guidance = "LAANC can't auto-approve here (0 ft on the UAS Facility Map); request authorization through FAA DroneZone.";
  } else if (laanc?.ceiling_ft > 0) {
    guidance = `LAANC can authorize up to ${laanc.ceiling_ft} ft above ground here where LAANC is available.`;
    if (!autoApproval) guidance += ' Request authorization through FAA DroneZone.';
  }
  return {
    id: 'faa.controlled', layer: 'faa_class_airspace', place, verdict: VERDICT.CHECK,
    summary: `${airspace}${names.length ? ` around ${names.join(', ')}` : ''}. You need FAA authorization before flying here. ${guidance} LAANC is available to Part 107 pilots and recreational flyers.`,
    quote: 'LAANC provides: Drone pilots with access to controlled airspace at or below 400 feet.',
    alternative: null, source: SOURCES.faa_laanc,
  };
}

export function controlledHeadline(place, laanc) {
  const channel = laanc?.ceiling_ft > 0 && laanc.airports.some(a => a.laanc)
    ? 'Get LAANC authorization first.'
    : 'Get FAA authorization through DroneZone first.';
  return `Check carefully: ${place}. ${channel}`;
}

export function checkAirspace(index, lon, lat, { inPA, bufferM, now }) {
  const { layers, manifest } = index;
  const rules = [];
  const near = [];
  const overhead = [];
  const checked = inPA && FAA_LAYERS.every(layer => layer in layers);
  const missing = REQUIRED_FAA_LAYERS.filter(layer => !Object.hasOwn(layers, layer));
  const airspace = {
    checked, class_at_surface: null, controlled: null, facility: { names: [], icao: [] }, laanc: null,
    overhead, links: LINKS, airac: { effective: manifest?.airac_effective ?? null, next: manifest?.airac_next ?? null },
  };
  if (!inPA) {
    Object.assign(airspace, airspaceAssessment(missing, rules, near, inPA));
    return { airspace, rules, near };
  }

  const contains = ({ f, bbox }) => inBbox(lon, lat, bbox) && pointInGeometry(lon, lat, f.geometry);
  const surface = candidates(index, 'faa_class_airspace', lon, lat).filter(({ f, bbox }) =>
    surfaceFloor(f.properties, 0) && CLASSES.includes(f.properties.CLASS) && contains({ f, bbox }));
  const cell = candidates(index, 'faa_uasfm', lon, lat).find(contains)?.f.properties;
  const surfaceClass = CLASSES.find(c => surface.some(({ f }) => f.properties.CLASS === c));
  airspace.controlled = Boolean(surfaceClass || cell) || (missing.length ? null : false);
  airspace.class_at_surface = surfaceClass ?? (CLASSES.includes(cell?.AIRSPACE_1) ? cell.AIRSPACE_1 : null);
  if (cell) airspace.laanc = {
    ceiling_ft: cell.CEILING == null || cell.CEILING === '' ? null : Number(cell.CEILING),
    airports: airportsIn(cell), map_effective: cell.MAP_EFF || null,
  };
  const facilities = surface.map(({ f }) => f.properties);
  airspace.facility = {
    names: [...new Set(facilities.map(p => p.NAME).filter(Boolean))],
    icao: [...new Set(facilities.map(p => p.ICAO_ID).filter(Boolean))],
  };
  if (!surfaceClass && cell) {
    airspace.facility.names = airspace.laanc.airports.map(a => a.name).filter(Boolean);
    airspace.facility.icao = airspace.laanc.airports.map(a => a.icao).filter(Boolean);
  }
  if (airspace.controlled) rules.push(controlledRule(airspace.class_at_surface, airspace.facility, airspace.laanc));

  function applyRestriction(entry, rule) {
    if (contains(entry)) rules.push(rule);
    else if (rule.verdict === VERDICT.RESTRICTED) {
      const distance = distanceToBoundaryM(lon, lat, entry.f.geometry);
      if (distance <= bufferM) near.push({
        place: rule.place, distance_m: Math.round(distance), rule_id: rule.id, source: rule.source,
      });
    }
  }

  for (const layer of ['faa_nsufr', 'faa_nsufr_part_time']) {
    for (const entry of candidates(index, layer, lon, lat, bufferM)) {
      if (inBbox(lon, lat, entry.bbox, bufferM)) {
        applyRestriction(entry, securityRule(entry.f.properties, layer, layer === 'faa_nsufr_part_time', now));
      }
    }
  }
  for (const entry of candidates(index, 'faa_sua', lon, lat, bufferM)) {
    const p = entry.f.properties;
    if (p.TYPE_CODE === 'R' && surfaceFloor(p, 400)) {
      if (!inBbox(lon, lat, entry.bbox, bufferM)) continue;
      const place = `Restricted area ${p.NAME}${p.CITY ? ` (${p.CITY})` : ''}`;
      applyRestriction(entry, {
        id: 'faa.sua.restricted', layer: 'faa_sua', place, verdict: VERDICT.RESTRICTED,
        summary: `${place} reaches the surface and prohibits drone flight when active (${p.TIMESOFUSE || 'published schedule unavailable'}; other times by NOTAM). Don't fly unless the controlling agency confirms it's inactive.`,
        quote: null, alternative: p.CONT_AGENT || null, source: SOURCES.faa_sua,
      });
    } else if (contains(entry)) overhead.push(p);
  }
  for (const { f } of layers.faa_stadiums || []) {
    if (pointDistanceM(lon, lat, ...f.geometry.coordinates) > STADIUM_RADIUS_M) continue;
    const place = f.properties.NAME;
    rules.push({
      id: 'faa.stadium', layer: 'faa_stadiums', place, verdict: VERDICT.CHECK,
      summary: `Within 3 nautical miles of ${place}. Major sporting events here (MLB, NFL, NCAA Division I football, major motor speedways) bring a temporary flight restriction that bans drones from about an hour before to an hour after the event. Check current TFRs before you fly.`,
      quote: null, alternative: null, source: SOURCES.faa_stadium,
    });
  }
  near.sort((a, b) => a.distance_m - b.distance_m);
  if (!missing.length && !airspace.controlled) {
    airspace.class_at_surface = 'G';
    if (!rules.length && !near.length) airspace.note = 'Class G (uncontrolled) at the surface up to the floor of controlled airspace above. No FAA authorization needed to fly at or below 400 ft here, but check TFRs.';
  }
  Object.assign(airspace, airspaceAssessment(missing, rules, near, inPA));
  return { airspace, rules, near };
}
