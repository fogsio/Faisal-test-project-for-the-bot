// Generates the extension icons (16, 48, 128 px) from code.
// Run: npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'extension', 'icons');

function icon(size) {
  const px = (x, y) => {
    const u = x / size;
    const v = y / size;
    // Rounded square background (dark green gradient).
    const radius = 0.22;
    const dx = Math.max(radius - u, 0, u - (1 - radius));
    const dy = Math.max(radius - v, 0, v - (1 - radius));
    const inside = dx * dx + dy * dy <= radius * radius;
    if (!inside) return [247, 242, 230];
    let r = 15 + 14 * v;
    let g = 42 + 26 * (1 - u);
    let b = 31 + 18 * v;
    // Sun.
    const sun = Math.hypot(u - 0.5, v - 0.38);
    if (sun <= 0.2) return [246, 196, 83];
    // Light hill.
    const hill = 0.7 - 0.16 * Math.sin(Math.PI * u);
    if (Math.abs(v - hill) <= 0.045) return [255, 255, 255];
    // Gold field line.
    if (Math.abs(v - 0.86) <= 0.04 && u > 0.2 && u < 0.8) return [246, 196, 83];
    return [r, g, b];
  };
  return encodePng(size, size, px);
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = join(outDir, `icon${size}.png`);
  writeFileSync(file, icon(size));
  console.log(`wrote ${file}`);
}
