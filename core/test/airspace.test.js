import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyLayers } from './fixtures/empty-layers.js';
import { buildIndex, checkPoint } from '../src/index.js';

const point = { lon: -77, lat: 40 };
const polygon = {
  type: 'Polygon',
  coordinates: [[[-77.01, 39.99], [-76.99, 39.99], [-76.99, 40.01], [-77.01, 40.01], [-77.01, 39.99]]],
};
const fc = features => ({ type: 'FeatureCollection', features });
const feature = (properties, geometry = polygon) => ({ type: 'Feature', geometry, properties });
const surface = { CLASS: 'D', LOWER_VAL: '0', LOWER_CODE: 'SFC', NAME: 'University Park', ICAO_ID: 'KUNV' };
const grid = { CEILING: 100, AIRSPACE_1: 'D', MAP_EFF: '11/26/2026', APT1_NAME: 'University Park',
  APT1_FAAID: 'UNV', APT1_ICAO: 'KUNV', APT1_LAANC: 1, APT5_FAAID: 'TST', APT5_LAANC: 0 };
const restricted = { TYPE_CODE: 'R', NAME: 'R-Test', CITY: 'Example', LOWER_VAL: '400',
  LOWER_CODE: 'SFC', TIMESOFUSE: '0800–1200', CONT_AGENT: 'Test agency' };
const close = { ...point, lon: -76.9898 };
const manifest = { airac_effective: '2026-11-26', airac_next: '2026-12-24' };
function check(layers, at = point, opts) {
  const county = { type: 'Polygon', coordinates: [[[-78, 39.8], [-76, 39.8], [-76, 40.2], [-78, 40.2], [-78, 39.8]]] };
  const data = { ...emptyLayers, counties: fc([feature({ COUNTY_NAME: 'Test County' }, county)]) };
  for (const [layer, features] of Object.entries(layers)) data[layer] = fc(features);
  return checkPoint(at, buildIndex(data, manifest), opts);
}

test('Class E 700/1200 AGL and MSL shelves leave Class G at the surface', () => {
  const result = check({ faa_class_airspace: [
    feature({ ...surface, CLASS: 'E', LOWER_VAL: 700 }),
    feature({ ...surface, CLASS: 'E', LOWER_VAL: 1200 }),
    feature({ ...surface, CLASS: 'C', LOWER_CODE: 'MSL' }),
  ] });
  assert.equal(result.verdict, 'ok');
  assert.equal(result.airspace.checked, true);
  assert.equal(result.airspace.controlled, false);
  assert.equal(result.airspace.class_at_surface, 'G');
  assert.match(result.airspace.note, /No FAA authorization needed/);
  assert.match(result.headline, /No land ban found.*Class G/);
  assert.deepEqual(result.airspace.airac, { effective: '2026-11-26', next: '2026-12-24' });
});

test('each surface class requires authorization, with DroneZone when there is no cell', () => {
  for (const CLASS of ['B', 'C', 'D', 'E']) {
    const result = check({ faa_class_airspace: [feature({ ...surface, CLASS })] });
    assert.equal(result.verdict, 'check');
    assert.equal(result.airspace.controlled, true);
    assert.equal(result.airspace.status, 'authorization_required');
    assert.equal(result.airspace.class_at_surface, CLASS);
    assert.equal(result.airspace.laanc, null);
    assert.match(result.headline, /DroneZone/);
    assert.match(result.rules[0].summary, /request authorization through FAA DroneZone/i);
  }
});

test('controlled airspace uses facilities and LAANC airport flags and ceiling', () => {
  const result = check({ faa_class_airspace: [feature(surface)], faa_uasfm: [feature(grid)] });
  assert.equal(result.rules[0].id, 'faa.controlled');
  assert.equal(result.headline, 'Check carefully: Class D airspace (University Park, TST). Get LAANC authorization first.');
  assert.deepEqual(result.airspace.facility, { names: ['University Park'], icao: ['KUNV'] });
  assert.deepEqual(result.airspace.laanc, {
    ceiling_ft: 100, map_effective: '11/26/2026',
    airports: [
      { faaid: 'UNV', icao: 'KUNV', name: 'University Park', laanc: true },
      { faaid: 'TST', icao: null, name: null, laanc: false },
    ],
  });
  assert.match(result.rules[0].summary, /100 ft above ground here.*Part 107 pilots and recreational flyers/);
  assert.match(result.airspace.links.laanc_providers, /faa\.gov/);
  assert.equal(result.summary.next_actions[0].url, result.airspace.links.laanc_providers);
});

test('a zero ceiling and a grid without a surface polygon still require authorization', () => {
  const result = check({ faa_uasfm: [feature({ ...grid, CEILING: 0, AIRSPACE_1: 'C' })] });
  assert.equal(result.airspace.class_at_surface, 'C');
  assert.equal(result.airspace.controlled, true);
  assert.equal(result.airspace.laanc.ceiling_ft, 0);
  assert.deepEqual(result.summary.next_actions[0], {
    label: 'Request authorization in FAA DroneZone', kind: 'laanc', url: result.airspace.links.dronezone,
  });
  assert.match(result.rules[0].summary, /can't auto-approve.*DroneZone/);
  const unavailable = check({ faa_uasfm: [feature({ ...grid, APT1_LAANC: 0 })] });
  assert.match(unavailable.headline, /DroneZone/);
});

test('controlled airspace and facility map cells have no buffer', () => {
  const result = check({ faa_class_airspace: [feature(surface)], faa_uasfm: [feature(grid)] }, close);
  assert.equal(result.verdict, 'ok');
  assert.deepEqual(result.near_boundaries, []);
});

test('national security restrictions override a controlled-airspace check and carry contact information', () => {
  const result = check({ faa_class_airspace: [feature(surface)],
    faa_nsufr: [feature({ Base: 'Test Base', Facility: 'Test Facility', POC: 'Test contact' })] });
  assert.equal(result.verdict, 'restricted');
  assert.equal(result.rules[0].id, 'faa.nsufr');
  assert.match(result.rules[0].summary, /Test Base \/ Test Facility.*400 feet/);
  assert.match(result.rules[0].alternative, /Test contact/);
  assert.equal(result.rules[1].id, 'faa.controlled');
});

test('part-time restrictions are restricted during the published window and check outside it', () => {
  const layers = { faa_nsufr_part_time: [feature({ Base: 'Timed Base', ACTIVETIME: 1000, ENDTIME: 2000 })] };
  for (const [now, verdict] of [[999, 'check'], [1000, 'restricted'], [1500, 'restricted'], [2000, 'restricted'], [2001, 'check']]) {
    const result = check(layers, point, { now });
    assert.equal(result.verdict, verdict);
    assert.equal(result.airspace.status, verdict === 'restricted' ? 'restricted' : 'conditional');
    assert.match(result.rules[0].summary, /00:00:01.000Z.*00:00:02.000Z/);
  }
  assert.equal(check(layers, close, { now: 1500 }).verdict, 'check');
  assert.equal(check(layers, close, { now: 2001 }).verdict, 'ok');
});

test('both permanent security and low restricted SUA boundaries use the buffer', () => {
  for (const [layer, props, id] of [
    ['faa_nsufr', { Base: 'Test base' }, 'faa.nsufr'],
    ['faa_sua', restricted, 'faa.sua.restricted'],
  ]) {
    const layers = { [layer]: [feature(props)] };
    assert.equal(check(layers).rules[0].id, id);
    assert.equal(check(layers).verdict, 'restricted');
    const near = check(layers, close);
    assert.equal(near.verdict, 'check');
    assert.equal(near.airspace.status, 'conditional');
    assert.equal(near.airspace.title, 'Near restricted airspace');
    assert.equal(near.ground.status, 'no_mapped_restriction');
    assert.match(near.airspace.detail, /\d+ m from .*Boundaries are approximate/);
    assert.equal(near.near_boundaries[0].rule_id, id);
    assert.equal(check(layers, close, { bufferM: 0 }).verdict, 'ok');
  }
  const rule = check({ faa_sua: [feature(restricted)] }).rules[0];
  assert.match(rule.summary, /0800–1200; other times by NOTAM/);
  assert.equal(rule.alternative, 'Test agency');
});

test('high restricted areas, MOAs and alert areas are informational', () => {
  const overhead = [{ ...restricted, LOWER_VAL: '401' }, { ...restricted, TYPE_CODE: 'MOA' },
    { ...restricted, TYPE_CODE: 'A' }];
  const result = check({ faa_sua: overhead.map(p => feature(p)) });
  assert.equal(result.verdict, 'ok');
  assert.deepEqual(result.airspace.overhead, overhead);
});

test('stadium point triggers a TFR reminder at 5 km and not at 6 km', () => {
  const layers = { faa_stadiums: [feature({ NAME: 'Test Stadium' }, { type: 'Point', coordinates: [-77, 40] })] };
  const near = check(layers, { ...point, lat: 40 + 5 / 111.195 });
  assert.equal(near.verdict, 'check');
  assert.equal(near.rules[0].id, 'faa.stadium');
  assert.equal(near.rules[0].quote, null);
  assert.equal(check(layers, { ...point, lat: 40 + 6 / 111.195 }).verdict, 'ok');
});
