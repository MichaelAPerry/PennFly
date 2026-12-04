import { FAA_LAYERS } from '../../src/airspace.js';
import { LAYERS } from '../../src/node.js';

// Empty collections represent layers that loaded successfully but have no matching features.
// Omit counties so synthetic points can use the existing Pennsylvania bounding-box fallback.
export const emptyLayers = Object.fromEntries([...LAYERS, ...FAA_LAYERS]
  .filter(layer => layer !== 'counties')
  .map(layer => [layer, { type: 'FeatureCollection', features: [] }]));
