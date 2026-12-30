// Removes the previous Vite build output before a new build.
// Only touches the generated assets/ folder, never src/, public/ or tests/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'assets');
fs.rmSync(assets, { recursive: true, force: true });
console.log('cleaned', assets);
