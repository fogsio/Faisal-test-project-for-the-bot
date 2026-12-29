// Copies the Vite build (dist/) into the project root so GitHub Pages can serve
// projects/bidhra/ directly, and writes a service worker that precaches every
// built file with relative paths.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html is missing. Run "vite build" first.');
  process.exit(1);
}

// 1. Remove generated files from a previous build.
for (const name of ['assets', 'icons']) {
  rmSync(join(root, name), { recursive: true, force: true });
}

// 2. Publish the built page and its public files.
cpSync(join(dist, 'index.html'), join(root, 'index.html'));
cpSync(join(dist, 'assets'), join(root, 'assets'), { recursive: true });
cpSync(join(dist, 'icons'), join(root, 'icons'), { recursive: true });
cpSync(join(dist, 'manifest.webmanifest'), join(root, 'manifest.webmanifest'));

// 3. Write sw.js with the exact list of files to cache offline.
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const built = readdirSync(join(dist, 'assets'))
  .sort()
  .map((f) => `./assets/${f}`);
const precache = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', ...built];

let hash = 5381;
for (const ch of JSON.stringify(precache) + html.length) hash = ((hash * 33) ^ ch.codePointAt(0)) >>> 0;
const version = hash.toString(36);

let sw = readFileSync(join(dist, 'sw.js'), 'utf8');
if (!sw.includes('__VERSION__') || !sw.includes('__PRECACHE__')) {
  console.error('dist/sw.js does not contain the version/precache placeholders.');
  process.exit(1);
}
sw = sw.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache));
writeFileSync(join(root, 'sw.js'), sw);

console.log('Published to the project root:');
console.log('  index.html');
console.log(`  assets/ (${built.length} files)`);
console.log('  icons/, manifest.webmanifest, sw.js');
console.log(`  precache: ${precache.join(' ')}`);
console.log(`  service worker version: ${version}`);
