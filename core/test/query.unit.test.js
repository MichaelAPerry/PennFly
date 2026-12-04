// Every rule branch, on tiny synthetic layers, so the logic is checkable without any downloaded data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, checkPoint } from '../src/query.js';
import { GROUND_STATUS } from '../src/index.js';
import { emptyLayers } from './fixtures/empty-layers.js';

const sq = (x0, y0, s) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]]] });
const fc = (...features) => ({ type: 'FeatureCollection', features });
const feat = (properties, geometry) => ({ type: 'Feature', properties, geometry });

// A fake "county" covering a patch of central PA, with land parcels inside it.
const layers = {
  ...emptyLayers,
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
};
const index = buildIndex(layers);

const at = (lat, lon) => checkPoint({ lat, lon }, index);

test('state game lands are restricted and cite 58 Pa. Code 135.41', () => {
  const r = at(40.62, -77.88);
  assert.equal(r.verdict, 'restricted');
  assert.equal(r.rules[0].id, 'pgc.state_game_lands');
  assert.equal(r.rules[0].ground_status, 'prohibited');
  assert.equal(r.ground.status, 'prohibited');
  assert.deepEqual(r.ground.places, ['State Game Lands #999']);
  assert.deepEqual(r.summary.next_actions.map(action => action.kind), ['nearest', 'source', 'tfr']);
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
  assert.equal(r.ground.status, 'conditions_apply');
  assert.equal(r.summary.status, 'conditions');
});

test('general state forest land is check-carefully', () => {
  const r = at(40.62, -77.58);
  assert.equal(r.verdict, 'check');
  assert.equal(r.rules[0].id, 'dcnr.state_forest');
  assert.deepEqual(r.summary.next_actions[0], {
    label: 'Read the rules for this land', kind: 'source', url: r.rules[0].source.url,
  });
  assert.ok(r.summary.next_actions.every(action => action.kind !== 'landowner'));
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

test('open land has no mapped restrictions and still carries caveats', () => {
  const r = at(41.2, -77.2);
  assert.equal(r.verdict, 'ok');
  assert.equal(r.county, 'TESTCO');
  assert.equal(r.airspace.checked, true);
  assert.equal(r.ground.status, 'no_mapped_restriction');
  assert.equal(r.airspace.status, 'no_mapped_restriction');
  assert.equal(r.summary.status, 'no_mapped');
  assert.deepEqual(r.summary.next_actions.map(action => action.kind), ['landowner', 'tfr']);
  assert.match(r.disclaimer, /Not legal advice/);
  assert.ok(r.not_checked.length >= 3);
});

test('a point just outside a restricted boundary is downgraded to check-carefully', () => {
  // 0.0003 deg of latitude is about 33 m south of SGL 999's southern edge.
  const r = at(40.5997, -77.88);
  assert.equal(r.verdict, 'check');
  assert.equal(r.near_boundaries[0].place, 'State Game Lands #999');
  assert.equal(r.ground.status, 'uncertain');
  assert.match(r.ground.detail, /33 m from State Game Lands #999.*Boundaries are approximate/);
  assert.equal(r.summary.status, 'unverified');
  assert.ok(r.near_boundaries[0].distance_m <= 50);
  assert.equal(checkPoint({ lat: 40.5997, lon: -77.88 }, index, { bufferM: 10 }).verdict, 'ok');
});

test('outside every county is reported as outside Pennsylvania', () => {
  const r = at(39.29, -76.61);
  assert.equal(r.label, 'Outside Pennsylvania');
  assert.equal(r.rules.length, 0);
  assert.equal(r.ground.status, 'outside_coverage');
  assert.equal(r.summary.status, 'outside');
  assert.equal(r.airspace.status, 'unknown');
});

test('bad input throws', () => {
  assert.throws(() => checkPoint({ lat: NaN, lon: -77 }, index), TypeError);
});

// NPS: a federal fee tract is restricted, other parcels are possible inholdings, and units with no tract data are
// treated as NPS land for the whole boundary.
const npsIndex = buildIndex({
  ...emptyLayers,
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
  assert.equal(r.ground.status, 'permission_required');
  assert.equal(r.summary.status, 'permission');
  assert.deepEqual(r.summary.next_actions[0], {
    label: 'Contact the park before launching', kind: 'source', url: r.rules[0].source.url,
  });
  assert.match(r.rules[0].summary, /administered by the National Park Service/);
});

test('missing ground data overrides conditions and an empty match, while a known ban takes precedence', () => {
  const { game_lands, ...incomplete } = layers;
  const partial = buildIndex(incomplete);
  assert.equal(GROUND_STATUS.PERMITTED, 'permitted');
  for (const [lat, lon] of [[41.2, -77.2], [40.62, -77.68]]) {
    const result = checkPoint({ lat, lon }, partial);
    assert.equal(result.ground.status, 'unknown');
    assert.match(result.ground.detail, /game_lands/);
    assert.equal(result.summary.status, 'unverified');
    assert.equal(result.verdict, 'check');
  }
  assert.equal(checkPoint({ lat: 40.62, lon: -77.78 }, partial).ground.status, 'prohibited');
});

test('missing FAA data cannot look like a clear airspace check', () => {
  const landOnly = Object.fromEntries(Object.entries(layers).filter(([name]) => !name.startsWith('faa_')));
  const result = checkPoint({ lat: 41.2, lon: -77.2 }, buildIndex(landOnly));
  assert.equal(result.ground.status, 'no_mapped_restriction');
  assert.equal(result.airspace.status, 'unknown');
  assert.match(result.airspace.detail, /faa_class_airspace, faa_uasfm, faa_nsufr, faa_sua/);
  assert.equal(result.summary.status, 'unverified');
  assert.equal(result.verdict, 'check');
});

test('each required FAA layer can independently make airspace unknown', () => {
  for (const missing of ['faa_class_airspace', 'faa_uasfm', 'faa_nsufr', 'faa_sua']) {
    const incomplete = { ...layers };
    delete incomplete[missing];
    const result = checkPoint({ lat: 41.2, lon: -77.2 }, buildIndex(incomplete));
    assert.equal(result.airspace.status, 'unknown');
    assert.ok(result.airspace.detail.includes(missing));
    assert.equal(result.summary.status, 'unverified');
  }
});

test('live data goes stale at the AIRAC change or after 35 days', () => {
  const manifest = {
    built_at: '2026-12-04T00:00:00Z', airac_effective: '2026-11-26', airac_next: '2026-12-24',
  };
  const point = { lat: 41.2, lon: -77.2 };
  const dated = buildIndex(layers, manifest);
  const change = Date.parse(manifest.airac_next);
  const before = checkPoint(point, dated, { now: change - 1 }).live;
  assert.deepEqual(before, {
    tfr: 'not_checked', weather: 'not_checked', data_built: manifest.built_at,
    airac_effective: manifest.airac_effective, airac_next: manifest.airac_next, stale: false,
    notes: [
      'Temporary flight restrictions are not checked: check tfr.faa.gov or B4UFLY before every flight.',
      'Weather is not checked.',
    ],
  });
  for (const now of [change, change + 1]) {
    const after = checkPoint(point, dated, { now }).live;
    assert.equal(after.stale, true);
    assert.match(after.notes[2], /chart cycle changed on 2026-12-24/);
  }
  const old = buildIndex(layers, { built_at: manifest.built_at });
  const limit = Date.parse(manifest.built_at) + 35 * 86400_000;
  assert.equal(checkPoint(point, old, { now: limit }).live.stale, false);
  assert.match(checkPoint(point, old, { now: limit + 1 }).live.notes[2], /built more than 35 days ago/);
});

test('general state forest within the buffer of a wild area is uncertain, not "allowed with conditions"', () => {
  const r = at(40.67, -77.5502); // about 17 m west of Hush Wild Area, on general forest land
  assert.equal(r.rules[0].id, 'dcnr.state_forest');
  assert.equal(r.near_boundaries[0].place, 'Hush Wild Area (Testwood State Forest)');
  assert.equal(r.ground.status, GROUND_STATUS.UNCERTAIN);
  assert.equal(r.summary.status, 'unverified');
  assert.match(r.ground.detail, /Hush Wild Area/);
});

const corpsLayers = {
  ...layers,
  usace_sites: fc(
    feat({ ORG_CODE: 'LRP', FEATURENAME: 'Test Lock' }, sq(-77.95, 41, 0.02)),
    feat({ ORG_CODE: 'NAB', FEATURENAME: 'Test Lake' }, sq(-77.9, 41, 0.02)),
    feat({ ORG_CODE: 'NAP', FEATURENAME: 'Test Reservoir' }, sq(-77.85, 41, 0.02)),
  ),
  usace_fee_parcels: fc(
    feat({ ORG_CODE: 'LRP', PROPERTYIDCODE: 'LOCK-12', FEATURENAME: 'A' }, sq(-77.95, 41, 0.04)),
  ),
  local_parks: fc(
    feat({ PARK_NAME: 'Test Playground', PARK_TYPE: 'Neighborhood Parks', PREMISE_MUNICIPALITY: 'Test Borough',
      URL: 'https://example.org/playground' }, sq(-77.8, 41, 0.02)),
    feat({ PARK_NAME: 'Overlapping Local Park' }, sq(-77.8, 40.6, 0.22)),
  ),
};
const corpsIndex = buildIndex(corpsLayers);
const corpsAt = (lon, lat = 41.01) => checkPoint({ lat, lon }, corpsIndex);

test('LRP sites and fee parcels prohibit launching, using the site name when both match', () => {
  const site = corpsAt(-77.94);
  const parcel = corpsAt(-77.92);
  for (const result of [site, parcel]) {
    assert.equal(result.summary.title, "Don't launch here");
    assert.equal(result.ground.status, 'prohibited');
    assert.equal(result.rules[0].id, 'usace.lrp');
    assert.equal(result.rules[0].quote, 'The operation of aircraft on project lands at locations other than those designated by the District Commander is prohibited.');
    assert.equal(result.rules[0].sources.length, 2);
    assert.equal(result.summary.next_actions[0].kind, 'nearest');
  }
  assert.deepEqual(site.ground.places, ['Test Lock']);
  assert.deepEqual(parcel.ground.places, ['Corps project land (LOCK)']);
});

test('30 m outside Pittsburgh District Corps land is near-boundary and not confirmed', () => {
  const result = corpsAt(-77.94, 41 - 30 / 111320);
  assert.equal(result.ground.status, 'uncertain');
  assert.equal(result.summary.title, 'Not confirmed');
  assert.equal(result.near_boundaries[0].distance_m, 30);
});

test('Baltimore District Corps land requires permission and links the district policy', () => {
  const result = corpsAt(-77.89);
  assert.equal(result.summary.title, 'Permission needed');
  assert.equal(result.ground.status, 'permission_required');
  const [rule] = result.rules;
  assert.equal(rule.id, 'usace.nab');
  assert.equal(rule.quote, 'UAS are prohibited from flying over any USACE projects, except over lands designated by the District Commander, or Operations Project Manager.');
  assert.equal(rule.sources.length, 2);
  assert.deepEqual(result.summary.next_actions[0], {
    label: 'Ask the Corps project office', kind: 'contact', url: rule.source.url,
  });
});

test('Philadelphia District Corps land requires permission and describes the policy gap', () => {
  const result = corpsAt(-77.84);
  assert.equal(result.summary.title, 'Permission needed');
  assert.equal(result.rules[0].id, 'usace.other');
  assert.match(result.ground.detail, /has not verified/);
});

test('an easement-only point has no Corps rule because easements are excluded from ingest', () => {
  const result = corpsAt(-77.65);
  assert.equal(result.ground.status, 'no_mapped_restriction');
  assert.ok(result.rules.every(rule => !rule.id.startsWith('usace.')));
});

test('local park polygons require owner permission and link the park website', () => {
  const result = corpsAt(-77.79);
  assert.equal(result.summary.title, 'Permission needed');
  assert.equal(result.rules[0].id, 'local.park');
  assert.match(result.ground.detail, /Test Playground \(Neighborhood Parks, Test Borough\)/);
  assert.equal(result.rules[0].quote, null);
  assert.equal(result.summary.next_actions[0].url, 'https://example.org/playground');
  assert.equal(corpsAt(-77.79, 41 - 30 / 111320).ground.status, 'uncertain');
});

test('a local park outranks conditions but yields to a prohibition', () => {
  assert.equal(corpsAt(-77.59, 40.62).ground.status, 'permission_required');
  assert.equal(corpsAt(-77.78, 40.62).ground.status, 'prohibited');
});

test('each new ground layer is required for a clear result', () => {
  for (const missing of ['usace_sites', 'usace_fee_parcels', 'usace_padus', 'usace_structures', 'local_parks']) {
    const { [missing]: omitted, ...partial } = corpsLayers;
    const result = checkPoint({ lon: -77.65, lat: 41.01 }, buildIndex(partial));
    assert.equal(result.ground.status, 'unknown');
    assert.match(result.ground.detail, new RegExp(missing));
    assert.equal(result.summary.title, 'Not confirmed');
  }
});

test('structures prohibit launching in every district and take precedence over their project sites', () => {
  for (const [ORG_CODE, name, sources] of [
    ['LRP', 'Test Lock', 2], ['NAB', 'Test Lake', 2], [null, 'Other Project', 1],
  ]) {
    const x = -77.96;
    const index = buildIndex({
      ...layers,
      usace_sites: fc(feat({ ORG_CODE, FEATURENAME: name.toUpperCase() }, sq(x, 41, 0.02))),
      usace_padus: fc(feat({ ORG_CODE, name }, sq(x, 41, 0.02))),
      usace_structures: fc(feat({ ORG_CODE, name, kind: 'lock and dam' }, sq(x, 41, 0.02))),
    });
    const result = checkPoint({ lon: x + 0.01, lat: 41.01 }, index);
    assert.equal(result.summary.title, "Don't launch here");
    assert.equal(result.ground.status, 'prohibited');
    assert.deepEqual(result.ground.places, [name]);
    const [rule] = result.rules;
    assert.equal(result.rules.length, 1);
    assert.equal(rule.id, 'usace.structure');
    assert.equal(rule.sources.length, sources);
    assert.match(rule.summary, /don't fly over the lock or dam/);
    assert.match(rule.alternative, /OpenStreetMap/);
    if (ORG_CODE === 'NAB') {
      assert.match(rule.quote, /Operations Project Manager/);
      assert.match(rule.summary, /within 500 feet/);
    }
    const near = checkPoint({ lon: x + 0.01, lat: 41 - 30 / 111320 }, index);
    assert.equal(near.summary.title, 'Not confirmed');
    assert.ok(near.near_boundaries.some(boundary => boundary.rule_id === 'usace.structure'));
  }
});

test('Blue Marsh is prohibited on either Corps land layer', () => {
  const geometry = sq(-77.96, 41, 0.02);
  for (const layer of [
    { usace_sites: fc(feat({ ORG_CODE: 'NAP', FEATURENAME: 'BLUE MARSH LAKE' }, geometry)) },
    { usace_padus: fc(feat({ ORG_CODE: 'NAP', name: 'Blue Marsh Lake' }, geometry)) },
  ]) {
    const result = checkPoint({ lon: -77.95, lat: 41.01 }, buildIndex({ ...layers, ...layer }));
    assert.equal(result.ground.status, 'prohibited');
    const [rule] = result.rules;
    assert.equal(rule.id, 'usace.blue_marsh');
    assert.equal(rule.quote, 'Just a reminder that Blue Marsh Lake is a NO DRONE ZONE. Drone use is prohibited on park property');
    assert.equal(rule.sources.length, 2);
  }
});

test('Raystown PAD-US land requires NAB permission and a named site takes precedence on overlap', () => {
  const index = buildIndex({
    ...layers,
    usace_padus: fc(feat({ ORG_CODE: 'NAB', name: 'Raystown Lake' }, sq(-77.96, 41, 0.04))),
    usace_sites: fc(
      feat({ ORG_CODE: 'NAB', FEATURENAME: 'Raystown Recreation Area' }, sq(-77.96, 41, 0.02)),
      feat({ ORG_CODE: 'NAB', FEATURENAME: 'Other Lake' }, sq(-77.96, 41, 0.02)),
    ),
  });
  const padus = checkPoint({ lon: -77.93, lat: 41.01 }, index);
  assert.equal(padus.ground.status, 'permission_required');
  assert.equal(padus.rules[0].id, 'usace.nab');
  assert.deepEqual(padus.ground.places, ['Raystown Lake']);
  const overlap = checkPoint({ lon: -77.95, lat: 41.01 }, index);
  assert.deepEqual(overlap.rules.map(rule => rule.layer), ['usace_sites', 'usace_sites']);
  assert.deepEqual(overlap.ground.places, ['Raystown Recreation Area', 'Other Lake']);
});
