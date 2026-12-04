// Known real places against the real ingested data. Skipped until `ingest` has written data/dist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex, checkPoint } from '../src/query.js';
import { LAYERS, loadIndex, loadLayers } from '../src/node.js';
import { emptyLayers } from './fixtures/empty-layers.js';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', '..', 'data', 'dist');
const { points } = JSON.parse(readFileSync(join(here, 'fixtures', 'known_points.json'), 'utf8'));
const ready = existsSync(join(dist, 'manifest.json'));
const index = ready ? loadIndex(dist) : null;
const incompleteGround = ready && LAYERS.some(layer => !index.layers[layer]);

for (const p of points) {
  test(`known point: ${p.name}`, { skip: ready ? false : 'no data/dist: run the ingest first' }, () => {
    const r = checkPoint({ lat: p.lat, lon: p.lon }, index);
    // The offline snapshot can predate newly required layers. Keep checking its mapped rules and airspace.
    const groundUnknown = incompleteGround && ['conditions_apply', 'no_mapped_restriction'].includes(p.ground_status);
    const summaryStatus = groundUnknown && ['conditions', 'no_mapped'].includes(p.summary_status)
      ? 'unverified' : p.summary_status;
    assert.equal(r.verdict, summaryStatus === 'unverified' ? 'check' : p.verdict, r.headline);
    assert.equal(r.ground.status, groundUnknown ? 'unknown' : p.ground_status, r.ground.detail);
    assert.equal(r.airspace.status, p.airspace_status, r.airspace.detail);
    assert.equal(r.summary.status, summaryStatus, r.summary.detail);
    assert.equal(r.verdict, { dont_launch: 'restricted', no_mapped: 'ok' }[r.summary.status] ?? 'check');
    assert.equal(r.label, r.summary.title);
    const actions = r.summary.next_actions;
    assert.ok(actions.length >= 1 && actions.length <= 4);
    assert.equal(actions.at(-1).kind, 'tfr');
    assert.equal(new Set(actions.map(({ kind, url }) => `${kind} ${url}`)).size, actions.length);
    // A place's own rule may not be first once airspace rules apply, so look for it anywhere in the list.
    const rule = p.rule ? r.rules.find((x) => x.id === p.rule && (!p.place || x.place === p.place)) : null;
    if (p.rule) assert.ok(rule, `expected rule ${p.rule}${p.place ? ` at ${p.place}` : ''}; got ${r.rules.map((x) => `${x.id}@${x.place}`).join(', ')}`);
    if (p.airspace_class) assert.equal(r.airspace.class_at_surface, p.airspace_class);
    if ('laanc_ceiling_ft' in p) assert.equal(r.airspace.laanc?.ceiling_ft ?? null, p.laanc_ceiling_ft);
    if ('county' in p) assert.equal(r.county, p.county);
  });
}

test('removing each land layer prevents clear results for 300 seeded Pennsylvania points', { skip: !ready }, () => {
  const { layers, manifest } = loadLayers(dist);
  const now = Date.UTC(2026, 11, 4);
  let seed = 0x5041;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const points = [];
  while (points.length < 300) {
    const point = { lat: 39.72 + 2.55 * random(), lon: -80.52 + 5.83 * random() };
    if (checkPoint(point, index, { now }).county) points.push(point);
  }
  for (const missing of LAYERS) {
    // Supply empty synthetic collections for layers absent from the snapshot so each omission is tested alone.
    const partial = { ...emptyLayers, ...layers };
    delete partial[missing];
    const incomplete = buildIndex(partial, manifest);
    for (const point of points) {
      const result = checkPoint(point, incomplete, { now });
      assert.notEqual(result.summary.status, 'no_mapped', missing);
      assert.notEqual(result.ground.status, 'no_mapped_restriction', missing);
    }
  }
});
