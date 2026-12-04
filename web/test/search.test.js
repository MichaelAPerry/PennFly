import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPointHash, nominatimUrl, parseNominatimResults, parsePointHash } from '../view.js';

test('Nominatim URL encodes only the submitted query and keeps the search bounded to PA', () => {
  const url = new URL(nominatimUrl('  Main & 2nd #4  '));
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    format: 'jsonv2', limit: '5', countrycodes: 'us', viewbox: '-80.52,42.27,-74.69,39.72',
    bounded: '1', q: 'Main & 2nd #4',
  });
});

test('parses up to five valid named Nominatim points', () => {
  const result = { lat: '40.81', lon: '-77.85', display_name: 'State College, PA', type: 'town', class: 'place' };
  assert.deepEqual(parseNominatimResults([null, { ...result, lat: '91' }, { ...result, lon: '' }, result]),
    [{ lat: 40.81, lon: -77.85, label: 'State College, PA' }]);
  assert.equal(parseNominatimResults(Array(7).fill(result)).length, 5);
  assert.deepEqual(parseNominatimResults([]), []);
  assert.throws(() => parseNominatimResults({ error: 'unavailable' }), TypeError);
});

test('point hashes round-trip and other fragments are ignored', () => {
  const point = { lat: 41.48, lon: -77.6 };
  assert.equal(formatPointHash(point), '#41.48,-77.6');
  assert.deepEqual(parsePointHash(formatPointHash(point)), point);
  assert.deepEqual(parsePointHash('#41.48,-77.60'), point);
  assert.deepEqual(parsePointHash('#p=41.48,-77.60'), point);
  for (const hash of ['', '#sources', '#91,-77.6', '#41.48,-181', '#41.48', '41.48,-77.6']) {
    assert.equal(parsePointHash(hash), null);
  }
});

test('point hashes round to six decimals', () => {
  assert.equal(formatPointHash({ lat: 40.123456789, lon: -77.987654321 }), '#40.123457,-77.987654');
});
