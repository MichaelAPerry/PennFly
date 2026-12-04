// Every rule branch, on tiny synthetic layers, so the logic is checkable without any downloaded data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, checkPoint } from '../src/query.js';

const sq = (x0, y0, s) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]]] });
const fc = (...features) => ({ type: 'FeatureCollection', features });
const feat = (properties, geometry) => ({ type: 'Feature', properties, geometry });

// A fake "county" covering a patch of central PA, with land parcels inside it.
const index = buildIndex({
  counties: fc(feat({ COUNTY_NAME: 'TESTCO' }, sq(-78, 40.5, 1))),
  game_lands: fc(feat({ sgl: 999 }, sq(-77.9, 40.6, 0.05))),
  state_parks: fc(
    feat({ PARK_NAME: 'Example State Park', WEBLINK: 'https://example.org/park' }, sq(-77.8, 40.6, 0.05)),
    feat({ PARK_NAME: 'Hillman State Park' }, sq(-77.7, 40.6, 0.05)),
  ),
  state_forests: fc(
    feat({ SF_Name: 'Testwood', WnaType: 'None', WnaName: 'NA', DistrictName: 'Test' }, sq(-77.6, 40.6, 0.2)),
    feat({ SF_Name: 'Testwood', WnaType: 'Wild Area', WnaName: 'Hush Wild Area' }, sq(-77.55, 40.65, 0.05)),
    feat({ SF_Name: 'Testwood', WnaType: 'Natural Area (Proposed)', WnaName: 'Maybe NA' }, sq(-77.45, 40.65, 0.02)),
  ),
});

const at = (lat, lon) => checkPoint({ lat, lon }, index);

test('state game lands are restricted and cite 58 Pa. Code 135.41', () => {
  const r = at(40.62, -77.88);
  assert.equal(r.verdict, 'restricted');
  assert.equal(r.rules[0].id, 'pgc.state_game_lands');
  assert.match(r.rules[0].place, /#999/);
  assert.match(r.rules[0].source.title, /135\.41/);
  assert.ok(r.rules[0].alternative);
});

test('ordinary state park is restricted', () => {
  const r = at(40.62, -77.78);
  assert.equal(r.verdict, 'restricted');
  assert.equal(r.rules[0].id, 'dcnr.state_park');
  assert.equal(r.rules[0].link, 'https://example.org/park');
});

test('one of the six flying-site parks is check-carefully, not OK', () => {
  const r = at(40.62, -77.68);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'dcnr.state_park.flying_site_park');
});

test('general state forest land is check-carefully', () => {
  const r = at(40.62, -77.58);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'dcnr.state_forest');
});

test('wild area inside a forest is restricted, and the restricted rule sorts first', () => {
  const r = at(40.67, -77.53);
  assert.equal(r.verdict, 'restricted');
  assert.deepEqual(r.rules.map((x) => x.id), ['dcnr.state_forest.wild_natural_area', 'dcnr.state_forest']);
});

test('proposed natural area stays check-carefully and says so', () => {
  const r = at(40.66, -77.44);
  assert.equal(r.verdict, 'check');
  assert.ok(r.rules.some((x) => /proposed Natural Area/.test(x.summary)));
});

test('open land is OK but still carries the airspace caveat and disclaimer', () => {
  const r = at(41.2, -77.2);
  assert.equal(r.verdict, 'ok');
  assert.equal(r.county, 'TESTCO');
  assert.equal(r.airspace.checked, false);
  assert.match(r.disclaimer, /Not legal advice/);
  assert.ok(r.not_checked.length >= 3);
});

test('a point just outside a restricted boundary is downgraded to check-carefully', () => {
  // 0.0003 deg of latitude is about 33 m south of SGL 999's southern edge.
  const r = at(40.5997, -77.88);
  assert.equal(r.verdict, 'check');
  assert.equal(r.near_boundaries[0].place, 'State Game Lands #999');
  assert.ok(r.near_boundaries[0].distance_m <= 50);
  assert.equal(checkPoint({ lat: 40.5997, lon: -77.88 }, index, { bufferM: 10 }).verdict, 'ok');
});

test('outside every county is reported as outside Pennsylvania', () => {
  const r = at(39.29, -76.61);
  assert.equal(r.label, 'Outside Pennsylvania');
  assert.equal(r.rules.length, 0);
});

test('bad input throws', () => {
  assert.throws(() => checkPoint({ lat: NaN, lon: -77 }, index), TypeError);
});

// NPS: a federal fee tract is restricted, other parcels are possible inholdings, and units with no tract data are
// treated as NPS land for the whole boundary.
const npsIndex = buildIndex({
  counties: fc(feat({ COUNTY_NAME: 'TESTCO' }, sq(-78.2, 40.4, 1))),
  nps_boundaries: fc(
    feat({ UNIT_CODE: 'GETT', UNIT_NAME: 'Gettysburg National Military Park' }, sq(-78.0, 40.6, 0.1)),
    feat({ UNIT_CODE: 'VAFO', UNIT_NAME: 'Valley Forge National Historical Park' }, sq(-77.8, 40.6, 0.1)),
    feat({ UNIT_CODE: 'DEWA', UNIT_NAME: 'Delaware Water Gap National Recreation Area' }, sq(-77.6, 40.6, 0.1)),
    feat({ UNIT_CODE: 'UPDE', UNIT_NAME: 'Upper Delaware Scenic and Recreational River' }, sq(-77.4, 40.6, 0.1)),
  ),
  nps_tracts: fc(
    feat({ ALPHA: 'GETT', STATUS: 'Federal', Interest: 'Federal Land (Fee)' }, sq(-77.99, 40.61, 0.02)),
    feat({ ALPHA: 'VAFO', STATUS: 'Private', Interest: 'Private' }, sq(-77.79, 40.61, 0.02)),
    feat({ ALPHA: 'VAFO', STATUS: 'Federal', Interest: 'Federal Land (Fee)' }, sq(-77.79, 40.63, 0.02)),
    feat({ ALPHA: 'UPDE', STATUS: 'Private', Interest: 'Private' }, sq(-77.39, 40.61, 0.02)),
    feat({ ALPHA: 'GETT', STATUS: 'Public', Interest: 'Public' }, sq(-77.95, 40.65, 0.02)),
  ),
});

const npsAt = (lat, lon) => checkPoint({ lat, lon }, npsIndex);

test('NPS federal fee tract is restricted and cites Policy Memorandum 14-05', () => {
  const r = npsAt(40.62, -77.98);
  assert.equal(r.verdict, 'restricted');
  assert.equal(r.rules[0].id, 'nps.federal_land');
  assert.equal(r.rules[0].place, 'Gettysburg National Military Park');
  assert.match(r.rules[0].source.title, /14-05/);
});

test('NPS private tract inside a unit that has tracts is an inholding, not restricted', () => {
  const r = npsAt(40.62, -77.78);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'nps.inholding');
  assert.match(r.rules[0].summary, /may not be NPS-owned/);
});

test('NPS unit with no tract data is treated as restricted for the whole unit', () => {
  const r = npsAt(40.62, -77.55);
  assert.equal(r.verdict, 'restricted');
  assert.equal(r.rules[0].id, 'nps.federal_land');
  assert.match(r.rules[0].summary, /does not publish ownership data/);
});

test('NPS unit with private tract data still checks an UPDE inholding', () => {
  const r = npsAt(40.62, -77.38);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'nps.inholding');
  assert.equal(r.rules[0].place, 'Upper Delaware Scenic and Recreational River');
});

test('30 m outside a restricted NPS unit is check-carefully via near_boundaries', () => {
  const r = npsAt(40.59973, -77.55);
  assert.equal(r.verdict, 'check');
  assert.equal(r.near_boundaries[0].place, 'Delaware Water Gap National Recreation Area');
  assert.equal(r.near_boundaries[0].rule_id, 'nps.federal_land');
  assert.ok(r.near_boundaries[0].distance_m <= 50);
  assert.equal(checkPoint({ lat: 40.59973, lon: -77.55 }, npsIndex, { bufferM: 10 }).verdict, 'ok');
});

test('an NPS inholding boundary does not count as restricted near-boundary land', () => {
  const r = npsAt(40.59973, -77.78);
  assert.equal(r.verdict, 'ok');
  assert.equal(r.near_boundaries.length, 0);
});

test('an inholding near a federal fee tract still gets the restricted near-boundary warning', () => {
  const r = npsAt(40.6297, -77.78);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'nps.inholding');
  assert.equal(r.near_boundaries[0].rule_id, 'nps.federal_land');
  assert.equal(r.near_boundaries[0].place, 'Valley Forge National Historical Park');
  assert.ok(r.near_boundaries[0].distance_m <= 50);
});

test('a state- or city-owned tract inside an NPS unit is check-carefully with its own wording', () => {
  const r = npsAt(40.66, -77.94);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'nps.public_tract');
  assert.match(r.rules[0].summary, /administered by the National Park Service/);
});
