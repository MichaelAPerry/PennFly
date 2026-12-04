// Node-only helper: load data/dist into an index. The browser loads the same files with fetch().
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIndex } from './query.js';

export const LAYERS = ['game_lands', 'state_parks', 'state_forests', 'counties', 'nps_boundaries', 'nps_tracts'];

export function loadIndex(distDir) {
  const read = (f) => JSON.parse(readFileSync(join(distDir, f), 'utf8'));
  const layers = Object.fromEntries(LAYERS.map((n) => [n, read(`${n}.geojson`)]));
  const manifest = existsSync(join(distDir, 'manifest.json')) ? read('manifest.json') : null;
  return buildIndex(layers, manifest);
}
