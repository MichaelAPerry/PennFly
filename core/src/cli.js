#!/usr/bin/env node
// Usage: node core/src/cli.js <lat> <lon>   (reads data/dist; run the ingest first)
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPoint } from './query.js';
import { loadIndex } from './node.js';

const [lat, lon] = process.argv.slice(2).map(Number);
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'dist');
console.log(JSON.stringify(checkPoint({ lat, lon }, loadIndex(dist)), null, 2));
