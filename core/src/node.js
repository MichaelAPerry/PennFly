// Node-only helper: load data/dist into an index. The browser loads the same files with fetch().
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FAA_LAYERS } from './airspace.js';
import { buildIndex } from './query.js';
import { LAND_LAYERS as LAYERS } from './verdict.js';

export { LAYERS };

export function loadLayers(distDir) {
  const read = (f) => JSON.parse(readFileSync(join(distDir, f), 'utf8'));
  const layers = {};
  const manifest = existsSync(join(distDir, 'manifest.json')) ? read('manifest.json') : null;
  for (const name of [...LAYERS, ...FAA_LAYERS]) {
    const file = manifest?.layers?.[name]?.file ?? `${name}.geojson`;
    if (existsSync(join(distDir, file))) layers[name] = read(file);
  }
  return { layers, manifest };
}

export function loadIndex(distDir) {
  const { layers, manifest } = loadLayers(distDir);
  return buildIndex(layers, manifest);
}
