import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIndex, checkPoint, NOT_CHECKED, SOURCES } from '../../core/src/index.js';
import { geolocationMessage, legendGroups, searchInput, sheetState, airspaceView, ceilingBandFilter, stadiumCircles, firstSymbolLayerId, parsePoint, provenanceView, targetZoom, verdictView } from '../view.js';

test('overlays go below the first symbol layer or append when there are no symbols', () => {
  const background = { id: 'background', type: 'background' };
  assert.equal(firstSymbolLayerId({ layers: [
    background,
    { id: 'road-labels', type: 'symbol' },
    { id: 'place-labels', type: 'symbol' },
  ] }), 'road-labels');
  assert.equal(firstSymbolLayerId({ layers: [background] }), undefined);
  assert.equal(firstSymbolLayerId({ layers: [] }), undefined);
});

test('recentering zooms to at least 11 and preserves a closer zoom', () => {
  assert.equal(targetZoom(7), 11);
  assert.equal(targetZoom(11), 11);
  assert.equal(targetZoom(13.5), 13.5);
});

test('coordinates accept signed decimal pairs and reject invalid input', () => {
  assert.deepEqual(parsePoint(' 40.9, -77.6 '), { lat: 40.9, lon: -77.6 });
  assert.deepEqual(parsePoint('+90, -180'), { lat: 90, lon: -180 });
  for (const input of ['', ', ', '40.9 -77.6', '40, -77, 1', '91, -77', '40, -181', '0x28, -77']) {
    assert.equal(parsePoint(input), null, input);
  }
});

test('the view preserves rule wording, citations, and boundary distance', () => {
  const rule = {
    place: 'A park',
    summary: 'Inside the park.',
    quote: 'Only the designated flying site within each park is open to UAS use.',
    alternative: 'Contact the park office.',
    source: SOURCES.dcnr_parks_uas,
  };
  const view = verdictView({
    label: 'Check carefully', verdict: 'check', headline: 'Check carefully: A park.', county: 'Example',
    rules: [rule], near_boundaries: [{ distance_m: 22, place: 'Game lands' }],
    summary: { status: 'conditions', title: 'Rules apply here', detail: 'Rules apply at A park.', next_actions: [] },
    ground: { status: 'conditions_apply', title: 'Allowed with conditions', detail: 'Inside the park.' },
    live: { notes: [] },
    airspace: { status: 'unknown', title: 'Airspace not checked', detail: 'FAA data missing.' }, not_checked: NOT_CHECKED,
  });
  const { citation, ...renderedRule } = view.rules[0];
  assert.deepEqual(renderedRule, rule);
  assert.match(citation, /PA DCNR.*Unmanned Aerial Systems.*Verified 2026-12-03/);
  assert.deepEqual(view.boundaries, ['22 m from Game lands']);
  assert.deepEqual(view.notChecked, NOT_CHECKED);
  assert.equal(view.county, 'Example');
});

test('an outside-state result retains the core headline and airspace warning', () => {
  const result = checkPoint({ lat: 0, lon: 0 }, buildIndex({}));
  const view = verdictView(result);
  assert.equal(view.label, 'Outside Pennsylvania');
  assert.equal(view.headline, result.headline);
  assert.equal(view.county, 'Unavailable');
  assert.equal(view.summary.title, '– Outside Pennsylvania');
  assert.deepEqual(view.blocks.map(block => block.label), ['Ground', 'Airspace', 'Live conditions']);
  assert.equal(view.blocks[1].title, '? Airspace not checked');
  assert.equal(view.nextActions.at(-1).url, result.airspace.links.tfr);
  assert.deepEqual(view.rules, []);
  assert.equal(view.airspace.label, 'Airspace unavailable');
  assert.ok(view.airspace.lines.length);
  assert.deepEqual(view.airspace.links[2], ['B4UFLY', result.airspace.links.b4ufly]);
});

test('provenance includes the landing page, agency credit, and published dates', () => {
  const [entry] = provenanceView({ layers: { counties: {
    title: 'Counties', agency: 'PennDOT', dataset: 'County boundaries', upstream_last_edit: null,
    fetched_at: '2026-12-04T02:25:50+00:00', landing_page: 'https://data-pennshare.opendata.arcgis.com/',
    attribution: 'Data: Pennsylvania Department of Transportation.',
  } } });
  assert.deepEqual(entry, {
    title: 'Counties', agency: 'PennDOT', dataset: 'County boundaries', edited: 'not published',
    fetched: '2026-12-04', url: 'https://data-pennshare.opendata.arcgis.com/',
    attribution: 'Data: Pennsylvania Department of Transportation.',
  });
});

test('airspace view displays a zero ceiling, airport status, AIRAC and official links', () => {
  const { links } = checkPoint({ lat: 0, lon: 0 }, buildIndex({})).airspace;
  const view = airspaceView({
    checked: true, class_at_surface: 'D', facility: { names: ['Example'], icao: ['KTST'] },
    laanc: { ceiling_ft: 0, airports: [{ name: 'Example', icao: 'KTST', laanc: true },
      { name: 'Other', faaid: 'TST', laanc: false }] },
    airac: { effective: '2026-11-26', next: '2026-12-24' }, links,
  });
  assert.equal(view.label, 'Class D at the surface');
  assert.deepEqual(view.lines, [
    'Example · KTST', 'UAS Facility Map ceiling: 0 ft AGL', 'Example · KTST · LAANC available',
    'Other · TST · LAANC unavailable', 'AIRAC effective 2026-11-26 · Next 2026-12-24',
  ]);
  assert.deepEqual(view.links.map(([, url]) => url), [links.laanc_providers, links.dronezone, links.b4ufly, links.tfr]);
});

test('FAA provenance includes AIRAC dates and latest facility map effective date', () => {
  const [entry] = provenanceView({ layers: { faa_uasfm: {
    airac_effective: '2026-11-26', airac_next: '2026-12-24', map_eff_max: '2026-11-26',
  } } });
  assert.equal(entry.airac, 'AIRAC effective 2026-11-26 · Next 2026-12-24');
  assert.equal(entry.mapEffective, 'Latest facility map effective date 2026-11-26');
});

test('ceiling bands cover 0 to 400 feet without overlap', () => {
  assert.deepEqual([0, 1, 2, 3].map(index => ceilingBandFilter(index).slice(1).map(expr => expr[2])),
    [[0, 0], [1, 100], [101, 399], [400, 400]]);
});

test('stadium circles use point geometry and close the 3 NM ring', () => {
  const properties = { NAME: 'Example' };
  const [feature] = stadiumCircles({ features: [
    { geometry: { type: 'Point', coordinates: [-77, 40] }, properties },
  ] }, 5556).features;
  assert.equal(feature.geometry.type, 'Polygon');
  assert.equal(feature.properties, properties);
  const [ring] = feature.geometry.coordinates;
  assert.equal(ring.length, 65);
  assert.deepEqual(ring[64], ring[0]);
  assert.ok(Math.abs(ring[0][1] - (40 + 5.556 / 111.195)) < 0.000001);
});

test('verdict view preserves next actions and shows data date and stale warning', () => {
  const index = buildIndex({}, { built_at: '2026-12-04T02:25:50Z', airac_next: '2026-12-24' });
  const result = checkPoint({ lat: 41, lon: -77 }, index, { now: Date.UTC(2026, 11, 24) });
  const view = verdictView(result);
  assert.deepEqual(view.summary, {
    status: 'unverified', title: '? Not confirmed', detail: result.summary.detail,
  });
  assert.equal(view.blocks[0].title, '? Ground rules unknown');
  assert.deepEqual(view.blocks[2].lines, [
    ...result.live.notes.slice(0, 2), 'Data built 2026-12-04 UTC', result.live.notes[2],
  ]);
  assert.deepEqual(view.nextActions, result.summary.next_actions);
});

test('header search routes valid coordinates locally and trims address queries', () => {
  assert.deepEqual(searchInput(' 40.9, -77.6 '), { point: { lat: 40.9, lon: -77.6 } });
  assert.deepEqual(searchInput(' 123 Main St, Altoona '), { query: '123 Main St, Altoona' });
  assert.deepEqual(searchInput(''), { query: '' });
});

test('sheet cycles with the button and collapses on Escape', () => {
  assert.equal(sheetState('collapsed', 'next'), 'half');
  assert.equal(sheetState('half', 'next'), 'full');
  assert.equal(sheetState('full', 'next'), 'collapsed');
  assert.equal(sheetState('full', 'prev'), 'half');
  assert.equal(sheetState('collapsed', 'prev'), 'collapsed');
  assert.equal(sheetState('full', 'escape'), 'collapsed');
});

test('sheet snaps to the nearest height in either direction', () => {
  const sizes = [72, 360, 700];
  assert.equal(sheetState('collapsed', 'snap', 30, sizes), 'collapsed');
  assert.equal(sheetState('collapsed', 'snap', 200, sizes), 'half');
  assert.equal(sheetState('half', 'snap', 350, sizes), 'full');
  assert.equal(sheetState('full', 'snap', -450, sizes), 'half');
  assert.equal(sheetState('half', 'snap', -500, sizes), 'collapsed');
});

test('geolocation errors offer recovery without exposing browser errors', () => {
  assert.equal(geolocationMessage(1),
    'Location is off for this site. Allow it in your browser settings, or search for a place.');
  for (const code of [2, 3, undefined]) {
    assert.equal(geolocationMessage(code), "Couldn't get your location. Try again, or search for a place.");
  }
});

test('legend groups preserve input order, layer IDs and visibility defaults', () => {
  const controlled = { id: 'controlled', hidden: true };
  const parks = { id: 'parks' };
  const counties = { id: 'county-lines', hidden: true };
  const stadiums = { id: 'stadiums', hidden: true };
  const corps = { id: 'usace' };
  const structures = { id: 'usace-structures' };
  assert.deepEqual(legendGroups([controlled, parks, corps, structures, counties, stadiums]), [
    { title: 'Land', layers: [parks, corps, structures, counties] },
    { title: 'Airspace', layers: [controlled, stadiums] },
  ]);
});
