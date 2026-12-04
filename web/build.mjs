import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const web = fileURLToPath(new URL('.', import.meta.url));
const dist = join(web, 'dist');
const core = join(web, '../core/src');
const data = join(web, '../data/dist');
const vendor = join(web, 'node_modules/maplibre-gl/dist');
const manifest = JSON.parse(await readFile(join(data, 'manifest.json'), 'utf8'));

const shell = ['index.html', 'app.js', 'view.js', 'style.css', 'icon.svg'];
const coreFiles = await readdir(core);
const dataFiles = ['manifest.json', ...Object.values(manifest.layers).map(layer => layer.file)];
const vendorFiles = ['maplibre-gl.js', 'maplibre-gl.css', 'LICENSE.txt'];
const files = [
  ...shell.map(file => [web, file, file]),
  ...coreFiles.map(file => [core, file, `core/${file}`]),
  ...dataFiles.map(file => [data, file, `data/${file}`]),
  ...vendorFiles.map(file => [vendor, file, `vendor/${file}`]),
];
const worker = await readFile(join(web, 'sw.js'), 'utf8');
const digest = createHash('sha256').update(worker);

await rm(dist, { recursive: true, force: true });
await Promise.all(['core', 'data', 'vendor'].map(dir => mkdir(join(dist, dir), { recursive: true })));
for (const [directory, file, target] of files) {
  const source = join(directory, file);
  digest.update(target).update(await readFile(source));
  await cp(source, join(dist, target));
}

const cacheVersion = `${manifest.built_at}-${digest.digest('hex').slice(0, 12)}`;
await writeFile(join(dist, 'sw.js'), worker
  .replace('__CACHE_VERSION__', JSON.stringify(cacheVersion))
  .replace('__PRECACHE_FILES__', JSON.stringify(files.map(([, , target]) => target))));
console.log(`Built PennFly in ${dist}`);
