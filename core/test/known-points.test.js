// Known real places against the real ingested data. Skipped until `ingest` has written data/dist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPoint } from '../src/query.js';
import { loadIndex } from '../src/node.js';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', '..', 'data', 'dist');
const { points } = JSON.parse(readFileSync(join(here, 'fixtures', 'known_points.json'), 'utf8'));
const ready = existsSync(join(dist, 'manifest.json'));
const index = ready ? loadIndex(dist) : null;

for (const p of points) {
  test(`known point: ${p.name}`, { skip: ready ? false : 'no data/dist: run the ingest first' }, () => {
    const r = checkPoint({ lat: p.lat, lon: p.lon }, index);
    assert.equal(r.verdict, p.verdict, r.headline);
    if (p.rule) assert.equal(r.rules[0].id, p.rule);
    if (p.place) assert.equal(r.rules[0].place, p.place);
    if ('county' in p) assert.equal(r.county, p.county);
  });
}
