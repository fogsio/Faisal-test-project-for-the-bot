// Draws the Lawha app icons from code (no external images).
// Run: npm run icons
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public', 'icons');

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

function sdRoundRect(u, v, cx, cy, hx, hy, r) {
  const dx = Math.abs(u - cx) - (hx - r);
  const dy = Math.abs(v - cy) - (hy - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function inTriangle(u, v, a, b, c) {
  const d1 = (u - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (v - b[1]);
  const d2 = (u - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (v - c[1]);
  const d3 = (u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1]);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Colours one sample point. `pad` shrinks the artwork toward the centre
 * (used for the maskable icon, where Android may crop the edges).
 */
function shade(u, v, pad) {
  // Full-bleed dark violet background.
  let col = mix([38, 24, 84], [12, 10, 30], v);
  const warm = Math.max(0, 1 - Math.hypot(u - 0.18, v - 0.12) / 0.75);
  col = mix(col, [255, 150, 100], warm * 0.28);
  const cool = Math.max(0, 1 - Math.hypot(u - 0.9, v - 0.95) / 0.65);
  col = mix(col, [143, 139, 255], cool * 0.32);

  // Artwork coordinates (content scaled by `pad` around the centre).
  const x = 0.5 + (u - 0.5) / pad;
  const y = 0.5 + (v - 0.5) / pad;

  const frameOuter = sdRoundRect(x, y, 0.5, 0.52, 0.32, 0.3, 0.1);
  const frameInner = sdRoundRect(x, y, 0.5, 0.52, 0.255, 0.235, 0.065);

  if (frameOuter <= 0) {
    if (frameInner > 0) {
      // Frame border: warm gradient from cream to amber, brighter on top.
      const t = Math.min(1, Math.max(0, (x - 0.18) / 0.64));
      col = mix([255, 243, 223], [255, 168, 110], t * 0.75 + (1 - y) * 0.2);
    } else {
      // Picture inside the frame.
      col = mix([46, 30, 100], [20, 14, 48], Math.min(1, Math.max(0, (y - 0.26) / 0.5)));
      // Sun.
      if (Math.hypot(x - 0.37, y - 0.4) <= 0.075) col = mix([255, 213, 138], [255, 143, 118], (x - 0.3) / 0.15);
      // Back hill (violet) and front hill (coral).
      if (inTriangle(x, y, [0.485, 0.72], [0.66, 0.47], [0.79, 0.72])) col = [157, 140, 255];
      if (inTriangle(x, y, [0.255, 0.72], [0.46, 0.565], [0.67, 0.72])) col = [255, 143, 118];
      // Calm water strip at the bottom of the picture.
      if (y > 0.7) col = mix([255, 196, 140], [143, 139, 255], (x - 0.25) / 0.5);
    }
  }

  // Sparkle on the top corner of the frame.
  const sx = 0.8;
  const sy = 0.2;
  const du = Math.abs(x - sx);
  const dv = Math.abs(y - sy);
  if (du + dv <= 0.062 || (Math.max(du, dv) <= 0.022 && du + dv <= 0.085)) col = [255, 246, 228];

  return col;
}

// Colours are flattened to steps of 32 on purpose: it keeps the PNG files
// small (a few KB each) while still looking smooth at launcher sizes.
function icon(size, pad) {
  const step = 32;
  return encodePng(size, size, (px, py) => {
    const [r, g, b] = shade((px + 0.5) / size, (py + 0.5) / size, pad);
    return [Math.round(r / step) * step, Math.round(g / step) * step, Math.round(b / step) * step];
  });
}

mkdirSync(outDir, { recursive: true });
for (const old of ['icon-maskable-512.png', 'apple-touch-icon.png']) {
  rmSync(join(outDir, old), { force: true });
}
const outputs = [
  // 512 has extra padding and is declared as "any maskable" in the manifest.
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 0.86],
];
for (const [name, size, pad] of outputs) {
  const file = join(outDir, name);
  writeFileSync(file, icon(size, pad));
  console.log(`wrote ${name} (${size}x${size})`);
}
