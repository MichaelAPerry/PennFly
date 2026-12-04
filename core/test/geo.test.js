import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceToBoundaryM, inBbox, pointInGeometry } from '../src/geo.js';

const square = (x0, y0, s) => [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]];
const donut = { type: 'Polygon', coordinates: [square(-78, 40, 0.1), square(-77.97, 40.03, 0.04)] };

test('point in polygon respects holes', () => {
  assert.equal(pointInGeometry(-77.99, 40.01, donut), true);
  assert.equal(pointInGeometry(-77.95, 40.05, donut), false, 'inside the hole');
  assert.equal(pointInGeometry(-78.01, 40.05, donut), false, 'outside');
});

test('multipolygon matches any part', () => {
  const mp = { type: 'MultiPolygon', coordinates: [[square(-78, 40, 0.01)], [square(-77, 41, 0.01)]] };
  assert.equal(pointInGeometry(-76.995, 41.005, mp), true);
  assert.equal(pointInGeometry(-77.5, 40.5, mp), false);
});

test('distance to boundary is in metres', () => {
  // 0.001 deg of latitude is about 111 m.
  const d = distanceToBoundaryM(-77.95, 39.999, donut);
  assert.ok(Math.abs(d - 111.3) < 1, `got ${d}`);
});

test('bbox padding grows by metres', () => {
  const b = [-78, 40, -77.9, 40.1];
  assert.equal(inBbox(-78.0005, 40.05, b), false);
  assert.equal(inBbox(-78.0005, 40.05, b, 60), true);
});
