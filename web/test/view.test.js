import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIndex, checkPoint, NOT_CHECKED, SOURCES } from '../../core/src/index.js';
import { firstSymbolLayerId, parsePoint, provenanceView, targetZoom, verdictView } from '../view.js';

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
    airspace: { b4ufly: SOURCES.faa_b4ufly.url }, not_checked: NOT_CHECKED,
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
  assert.deepEqual(view.rules, []);
  assert.deepEqual(view.airspace, { label: 'Airspace not checked yet', url: result.airspace.b4ufly });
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
