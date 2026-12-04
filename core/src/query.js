// checkPoint: the pure point -> verdict function. No I/O; callers pass in the loaded layers.

import { buildGrid, candidates } from './grid.js';
import { checkAirspace, controlledHeadline } from './airspace.js';
import { bboxOf, distanceToBoundaryM, inBbox, pointInGeometry } from './geo.js';
import {
  DISCLAIMER, NOT_CHECKED, NO_STATE_RULE, RULE_FOR_LAYER, VERDICT, VERDICT_RANK,
} from './rules.js';
import { groundAssessment, liveAssessment, summarize } from './verdict.js';

/** Restricted boundaries closer than this get a "check carefully" warning: the data is not survey-grade. */
export const BOUNDARY_BUFFER_M = 50;

const PA_BBOX = [-80.52, 39.72, -74.69, 42.27];

/**
 * Prepare loaded GeoJSON for queries.
 * @param {Record<string, GeoJSON.FeatureCollection>} layers  land and FAA layers
 * @param {object} [manifest]  data/dist/manifest.json, for provenance and dates
 */
export function buildIndex(layers, manifest = null) {
  const index = { layers: {}, grids: {}, manifest };
  for (const [name, fc] of Object.entries(layers)) {
    if (!fc) continue;
    index.layers[name] = fc.features.map((f) => ({ f, bbox: f.bbox || bboxOf(f.geometry) }));
    const buffered = Object.hasOwn(RULE_FOR_LAYER, name) ||
      ['faa_nsufr', 'faa_nsufr_part_time', 'faa_sua'].includes(name);
    if (name !== 'faa_stadiums') {
      index.grids[name] = buildGrid(index.layers[name], buffered ? BOUNDARY_BUFFER_M : 0);
    }
  }

  // NPS needs one pre-pass: boundary verdicts depend on whether the unit has any tracts,
  // and tract features do not carry the unit name.
  const nps = { unitNames: {}, unitsWithTracts: new Set() };
  for (const { f } of index.layers.nps_boundaries || []) {
    const p = f.properties || {};
    const code = p.UNIT_CODE || p.ALPHA;
    if (code) nps.unitNames[code] = p.UNIT_NAME || code;
  }
  for (const { f } of index.layers.nps_tracts || []) {
    const code = (f.properties || {}).ALPHA;
    if (code) nps.unitsWithTracts.add(code);
  }
  index.nps = nps;
  return index;
}

function hits(index, name, lon, lat) {
  return candidates(index, name, lon, lat).filter(({ f, bbox }) => inBbox(lon, lat, bbox) && pointInGeometry(lon, lat, f.geometry));
}

/** Restricted parcels and local parks the point is just outside of. */
function nearLand(index, lon, lat, insidePlaces, bufferM) {
  const near = [];
  for (const name of Object.keys(RULE_FOR_LAYER)) {
    for (const { f, bbox } of candidates(index, name, lon, lat, bufferM)) {
      if (!inBbox(lon, lat, bbox, bufferM)) continue;
      const rule = RULE_FOR_LAYER[name](f.properties, index);
      if (rule.verdict !== VERDICT.RESTRICTED && rule.id !== 'local.park') continue;
      if (insidePlaces.has(rule.place)) continue;
      if (pointInGeometry(lon, lat, f.geometry)) continue;
      const d = distanceToBoundaryM(lon, lat, f.geometry);
      if (d <= bufferM) near.push({ place: rule.place, distance_m: Math.round(d), rule_id: rule.id, source: rule.source });
    }
  }
  return near.sort((a, b) => a.distance_m - b.distance_m);
}

function corpsProjectKey(place) {
  const name = place.trim().toLowerCase();
  if (/\bblue marsh\b/.test(name)) return 'blue marsh lake';
  if (name === 'francis e. walter recreation area') return 'francis e. walter dam';
  return name.replace(/ recreation area$/, ' lake');
}

function dataDates(manifest) {
  if (!manifest?.layers) return null;
  const out = {};
  for (const [name, m] of Object.entries(manifest.layers)) {
    out[name] = { agency: m.agency, dataset: m.dataset, upstream_last_edit: m.upstream_last_edit, fetched_at: m.fetched_at };
  }
  return out;
}

/**
 * @param {{lat:number, lon:number}} point  WGS84
 * @param {ReturnType<typeof buildIndex>} index
 * @param {{bufferM?: number, now?: number}} [opts]
 */
export function checkPoint(point, index, opts = {}) {
  const { lat, lon } = point;
  const bufferM = opts.bufferM ?? BOUNDARY_BUFFER_M;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new TypeError('lat and lon must be finite numbers');

  const county = hits(index, 'counties', lon, lat)[0]?.f.properties.COUNTY_NAME ?? null;
  const inPA = county !== null || (index.layers.counties ? false : inBbox(lon, lat, PA_BBOX));

  const now = opts.now ?? Date.now();
  const faa = checkAirspace(index, lon, lat, { inPA, bufferM, now });
  const base = {
    point: { lat, lon },
    county,
    airspace: faa.airspace,
    live: liveAssessment(index.manifest, now),
    not_checked: NOT_CHECKED,
    disclaimer: DISCLAIMER,
    data: dataDates(index.manifest),
  };

  if (!inPA) {
    const ground = groundAssessment(index.layers, [], [], inPA);
    const summary = summarize(ground, faa.airspace, []);
    return {
      ...base, ground, summary, verdict: VERDICT.CHECK, label: summary.title,
      headline: 'This spot is outside Pennsylvania. PennFly covers Pennsylvania.',
      rules: [], near_boundaries: [],
    };
  }

  const rules = [];
  const namedCorpsSites = new Set();
  const corpsProjects = new Set();
  const feeProjects = new Set();
  for (const name of Object.keys(RULE_FOR_LAYER)) {
    for (const { f } of hits(index, name, lon, lat)) {
      const p = f.properties;
      if (name === 'usace_sites' && p.FEATURENAME) namedCorpsSites.add(p.ORG_CODE);
      if (name === 'usace_fee_parcels' && namedCorpsSites.has(p.ORG_CODE)) continue;
      const rule = RULE_FOR_LAYER[name](p, index);
      if (name.startsWith('usace_') && name !== 'usace_fee_parcels') {
        const key = corpsProjectKey(rule.place);
        if (corpsProjects.has(key)) continue;
        corpsProjects.add(key);
      }
      if (name === 'usace_fee_parcels') {
        if (p.FEATURENAME && corpsProjects.has(corpsProjectKey(p.FEATURENAME))) continue;
        const key = JSON.stringify([p.ORG_CODE, rule.place]);
        if (feeProjects.has(key)) continue;
        feeProjects.add(key);
      }
      rules.push(rule);
    }
  }
  // Inside an NPS tract, the tract's own ownership rule replaces the unit-wide "may be an inholding" fallback.
  if (rules.some((r) => r.layer === 'nps_tracts')) {
    for (let i = rules.length - 1; i >= 0; i--) if (rules[i].layer === 'nps_boundaries' && rules[i].id === 'nps.inholding') rules.splice(i, 1);
  }
  if (rules.length === 0) rules.push(NO_STATE_RULE);
  rules.push(...faa.rules);
  rules.sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]);

  const insidePlaces = new Set(rules.filter(r => r.verdict === VERDICT.RESTRICTED || r.id === 'local.park').map(r => r.place));
  const landNear = nearLand(index, lon, lat, insidePlaces, bufferM);
  const near = [...landNear, ...faa.near].sort((a, b) => a.distance_m - b.distance_m);
  const ground = groundAssessment(index.layers, rules, landNear, inPA);
  const summary = summarize(ground, faa.airspace, rules);
  const verdict = summary.status === 'dont_launch' ? VERDICT.RESTRICTED :
    summary.status === 'no_mapped' ? VERDICT.OK : VERDICT.CHECK;

  const top = rules[0];
  let headline;
  if (verdict === VERDICT.RESTRICTED) headline = `Don't launch here: ${top.place}.`;
  else if (top.id === 'faa.controlled') headline = controlledHeadline(top.place, faa.airspace.laanc);
  else if (top.verdict === VERDICT.CHECK) headline = `Check carefully: ${top.place}.`;
  else if (near.length) headline = `Check carefully: ${near[0].distance_m} m from ${near[0].place}. Boundaries are approximate.`;
  else if (verdict === VERDICT.OK) headline = 'No land ban found, and the airspace here is uncontrolled (Class G). Check TFRs before you fly.';
  else headline = summary.detail;

  return { ...base, ground, summary, verdict, label: summary.title, headline, rules, near_boundaries: near };
}
