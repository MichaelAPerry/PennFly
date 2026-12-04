// checkPoint: the pure point -> verdict function. No I/O; callers pass in the loaded layers.

import { bboxOf, distanceToBoundaryM, inBbox, pointInGeometry } from './geo.js';
import {
  DISCLAIMER, NOT_CHECKED, NO_STATE_RULE, RULE_FOR_LAYER, VERDICT, VERDICT_LABEL, VERDICT_RANK,
} from './rules.js';

/** Restricted boundaries closer than this get a "check carefully" warning: the data is not survey-grade. */
export const BOUNDARY_BUFFER_M = 50;

const PA_BBOX = [-80.52, 39.72, -74.69, 42.27];

/**
 * Prepare loaded GeoJSON for queries.
 * @param {Record<string, GeoJSON.FeatureCollection>} layers  keys: game_lands, state_parks, state_forests, counties
 * @param {object} [manifest]  data/dist/manifest.json, for provenance and dates
 */
export function buildIndex(layers, manifest = null) {
  const index = { layers: {}, manifest };
  for (const [name, fc] of Object.entries(layers)) {
    if (!fc) continue;
    index.layers[name] = fc.features.map((f) => ({ f, bbox: f.bbox || bboxOf(f.geometry) }));
  }
  return index;
}

function hits(index, name, lon, lat) {
  return (index.layers[name] || []).filter(({ f, bbox }) => inBbox(lon, lat, bbox) && pointInGeometry(lon, lat, f.geometry));
}

/** Restricted parcels the point is outside of but within `bufferM` metres of. */
function nearRestricted(index, lon, lat, insideRuleIds, bufferM) {
  const near = [];
  for (const name of Object.keys(RULE_FOR_LAYER)) {
    for (const { f, bbox } of index.layers[name] || []) {
      if (!inBbox(lon, lat, bbox, bufferM)) continue;
      const rule = RULE_FOR_LAYER[name](f.properties);
      if (rule.verdict !== VERDICT.RESTRICTED || insideRuleIds.has(rule.place)) continue;
      if (pointInGeometry(lon, lat, f.geometry)) continue;
      const d = distanceToBoundaryM(lon, lat, f.geometry);
      if (d <= bufferM) near.push({ place: rule.place, distance_m: Math.round(d), rule_id: rule.id, source: rule.source });
    }
  }
  return near.sort((a, b) => a.distance_m - b.distance_m);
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
 * @param {{bufferM?: number}} [opts]
 */
export function checkPoint(point, index, opts = {}) {
  const { lat, lon } = point;
  const bufferM = opts.bufferM ?? BOUNDARY_BUFFER_M;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new TypeError('lat and lon must be finite numbers');

  const county = hits(index, 'counties', lon, lat)[0]?.f.properties.COUNTY_NAME ?? null;
  const inPA = county !== null || (index.layers.counties ? false : inBbox(lon, lat, PA_BBOX));

  const base = {
    point: { lat, lon },
    county,
    airspace: { checked: false, note: 'Airspace is not checked yet. Use B4UFLY or a LAANC provider.', b4ufly: 'https://www.faa.gov/uas/getting_started/b4ufly' },
    not_checked: NOT_CHECKED,
    disclaimer: DISCLAIMER,
    data: dataDates(index.manifest),
  };

  if (!inPA) {
    return {
      ...base, verdict: VERDICT.CHECK, label: 'Outside Pennsylvania',
      headline: 'This spot is outside Pennsylvania. PennFly only covers Pennsylvania state lands.',
      rules: [], near_boundaries: [],
    };
  }

  const rules = [];
  for (const name of Object.keys(RULE_FOR_LAYER)) {
    for (const { f } of hits(index, name, lon, lat)) rules.push(RULE_FOR_LAYER[name](f.properties));
  }
  if (rules.length === 0) rules.push(NO_STATE_RULE);
  rules.sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]);

  let verdict = rules[0].verdict;
  const near = nearRestricted(index, lon, lat, new Set(rules.map((r) => r.place)), bufferM);
  if (near.length && VERDICT_RANK[verdict] < VERDICT_RANK[VERDICT.CHECK]) verdict = VERDICT.CHECK;

  const top = rules[0];
  let headline;
  if (verdict === VERDICT.RESTRICTED) headline = `Don't launch here: ${top.place}.`;
  else if (top.verdict === VERDICT.CHECK) headline = `Check carefully: ${top.place}.`;
  else if (near.length) headline = `Check carefully: ${near[0].distance_m} m from ${near[0].place}. Boundaries are approximate.`;
  else headline = 'No state-land launch ban here. Check airspace before you fly.';

  return { ...base, verdict, label: VERDICT_LABEL[verdict], headline, rules, near_boundaries: near };
}
