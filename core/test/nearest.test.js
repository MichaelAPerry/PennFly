import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildIndex, checkPoint, nearestAlternative } from '../src/index.js';
import { loadIndex } from '../src/node.js';
import { emptyLayers } from './fixtures/empty-layers.js';

const origin = { lat: 40.75, lon: -77.75 };

function square(west, south, east, north, properties = {}) {
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties,
      geometry: {
        type: 'Polygon',
        coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
      },
    }],
  };
}

const coverage = {
  ...emptyLayers,
  counties: square(-78, 40.5, -77.5, 41, { COUNTY_NAME: 'Test County' }),
};
const game_lands = square(-77.7525, 40.7475, -77.7475, 40.7525, { sgl: 123 });

test('finds a check spot beyond the square and an OK spot beyond its buffer', () => {
  const index = buildIndex({ ...coverage, game_lands });
  assert.equal(checkPoint(origin, index).verdict, 'restricted');
  const result = nearestAlternative(index, origin, { stepM: 25, maxM: 500 });
  assert.equal(result.not_restricted.result.verdict, 'check');
  assert.equal(result.ok.result.verdict, 'ok');
  assert.ok(Math.abs(result.not_restricted.distance_m - 211) <= 25);
  assert.ok(Math.abs(result.ok.distance_m - 261) <= 25);
  assert.equal(result.searched_m, 275);
});

test('returns nulls when the search stays restricted, including the partial final ring', () => {
  const index = buildIndex({ ...coverage, game_lands });
  assert.deepEqual(nearestAlternative(index, origin, { maxM: 175 }), {
    ok: null, not_restricted: null, searched_m: 175, step_m: 100,
  });
});

test('keeps the nearest check result while searching farther for OK', () => {
  const index = buildIndex({
    ...coverage,
    game_lands,
    faa_class_airspace: square(-77.755, 40.745, -77.745, 40.755, {
      CLASS: 'D', LOWER_CODE: 'SFC', LOWER_VAL: 0, NAME: 'Test Airport',
    }),
  });
  const result = nearestAlternative(index, origin, { stepM: 50, maxM: 600 });
  assert.equal(result.not_restricted.result.airspace.class_at_surface, 'D');
  assert.equal(result.not_restricted.result.verdict, 'check');
  assert.equal(result.ok.result.verdict, 'ok');
  assert.ok(result.ok.distance_m - result.not_restricted.distance_m > 150);
});

test('skips points outside Pennsylvania even if they would be the first check result', () => {
  const counties = square(-77.751, 40.749, -77.749, 40.751, { COUNTY_NAME: 'Test County' });
  const index = buildIndex({ ...coverage, counties, game_lands });
  const result = nearestAlternative(index, origin, { maxM: 500 });
  assert.equal(result.ok, null);
  assert.equal(result.not_restricted, null);
});

const dist = fileURLToPath(new URL('../../data/dist/', import.meta.url));
const ready = existsSync(new URL('manifest.json', new URL('../../data/dist/', import.meta.url)));
const index = ready ? loadIndex(dist) : null;
const options = { skip: !ready && 'no data/dist: run the ingest first' };

test('grid and full-layer scans agree for 350 seeded random Pennsylvania points', options, () => {
  const brute = { ...index, grids: undefined };
  let seed = 0xac3f19;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const now = Date.UTC(2026, 11, 3);
  for (let count = 0; count < 350;) {
    const point = { lat: 39.72 + 2.55 * random(), lon: -80.52 + 5.83 * random() };
    const expected = checkPoint(point, brute, { now });
    assert.deepEqual(checkPoint(point, index, { now }), expected, JSON.stringify(point));
    if (expected.county) count++;
  }
});

test('indexed search performance on the built layers', options, t => {
  const now = Date.UTC(2026, 11, 3);
  for (const [label, lat, lon] of [
    ['Letterkenny', 40.02077, -77.69888],
    ['SGL 176', 40.775, -77.95],
    ['Pittsburgh airport vicinity', 40.49, -80.23],
  ]) {
    const start = performance.now();
    const result = nearestAlternative(index, { lat, lon }, { now, maxM: 10_000 });
    const time = performance.now() - start;
    t.diagnostic(`${label} (${lat}, ${lon}): ${time.toFixed(1)} ms, searched ${result.searched_m} m`);
    assert.ok(time < 5000, `${label} took ${time.toFixed(1)} ms`);
  }
});
