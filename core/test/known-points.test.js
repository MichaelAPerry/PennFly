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
    // A place's own rule may not be first once airspace rules apply, so look for it anywhere in the list.
    const rule = p.rule ? r.rules.find((x) => x.id === p.rule && (!p.place || x.place === p.place)) : null;
    if (p.rule) assert.ok(rule, `expected rule ${p.rule}${p.place ? ` at ${p.place}` : ''}; got ${r.rules.map((x) => `${x.id}@${x.place}`).join(', ')}`);
    if (p.airspace_class) assert.equal(r.airspace.class_at_surface, p.airspace_class);
    if ('laanc_ceiling_ft' in p) assert.equal(r.airspace.laanc?.ceiling_ft ?? null, p.laanc_ceiling_ft);
    if ('county' in p) assert.equal(r.county, p.county);
  });
}
