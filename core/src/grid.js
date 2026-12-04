import { bboxPaddingDegrees } from './geo.js';

const CELL_DEG = 0.05;
const cell = degrees => Math.floor(degrees / CELL_DEG);
const key = (x, y) => `${x},${y}`;

export function buildGrid(entries, bufferM) {
  const cells = new Map();
  const [, dy] = bboxPaddingDegrees(0, bufferM);
  for (const entry of entries) {
    const [west, south, east, north] = entry.bbox;
    const [dx] = bboxPaddingDegrees(Math.max(Math.abs(south), Math.abs(north)) + dy, bufferM);
    if (![west, south, east, north, dx].every(Number.isFinite) ||
        south - dy <= -90 || north + dy >= 90) {
      // Fall back to the original layer order for unusual bounds.
      return null;
    }
    for (let y = cell(south - dy); y <= cell(north + dy); y++) {
      for (let x = cell(west - dx); x <= cell(east + dx); x++) {
        const id = key(x, y);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(entry);
      }
    }
  }
  return { cells, bufferM };
}

export function candidates(index, name, lon, lat, bufferM = 0) {
  const grid = index.grids?.[name];
  if (!grid || !(bufferM <= grid.bufferM)) return index.layers[name] || [];
  return grid.cells.get(key(cell(lon), cell(lat))) || [];
}
