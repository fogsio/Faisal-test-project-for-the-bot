// Generates the PWA icons as real pixel art PNG files, with no dependencies.
// Run: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// ------------------------------------------------------------------ PNG writer
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- Pixel drawing
const N = 32; // art grid, scaled up to the icon size
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function drawIcon(maskable) {
  const grid = new Array(N * N).fill(null);
  const set = (x, y, col) => {
    if (x >= 0 && y >= 0 && x < N && y < N) grid[y * N + x] = col;
  };
  const fillEllipse = (cx, cy, rx, ry, col) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
        const dx = (x - cx) / (rx + 0.01);
        const dy = (y - cy) / (ry + 0.01);
        if (dx * dx + dy * dy <= 1) set(x, y, col);
      }
    }
  };
  const fillRect = (x, y, w, h, col) => {
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) set(x + i, y + j, col);
  };

  // Sky gradient (maskable: full bleed; normal: rounded corners drawn by the launcher mask).
  const top = rgb('#2f6fa8');
  const bot = rgb('#a9e0f2');
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const t = y / (N - 1);
      const col = mix(top, bot, t);
      const hl = x > 20 && y < 14 ? 0.08 : 0;
      set(x, y, [Math.min(255, col[0] + hl * 255), Math.min(255, col[1] + hl * 255), Math.min(255, col[2] + hl * 255)]);
    }
  }
  // Sun and cloud.
  fillEllipse(24, 7, 3, 3, rgb('#fff0a0'));
  fillEllipse(24, 7, 2, 2, rgb('#fffbe0'));
  fillEllipse(7, 6, 3.4, 1.4, rgb('#ffffff'));
  fillEllipse(9.5, 5.4, 2, 1.2, rgb('#ffffff'));
  fillEllipse(5, 6.6, 2.2, 1, rgb('#d6ecf6'));
  // Far island.
  fillEllipse(6, 16, 3, 1, rgb('#4a8a6a'));
  fillRect(4, 17, 4, 1, rgb('#3a6a5a'));
  fillRect(5, 18, 2, 1, rgb('#2f574c'));
  // Main island: rock underside.
  const rockA = rgb('#5a4a6a');
  const rockB = rgb('#3d3350');
  for (let x = 2; x < 30; x += 1) {
    const k = (x - 15.5) / 14;
    if (Math.abs(k) >= 1) continue;
    const bottom = 23 + 6 * Math.sqrt(1 - k * k);
    for (let y = 22; y <= bottom; y += 1) set(x, Math.round(y), y > 25.5 ? rockB : rockA);
  }
  fillRect(9, 28, 2, 2, rockB);
  fillRect(15, 29, 2, 2, rockB);
  fillRect(21, 28, 2, 1, rockB);
  // Grass cap.
  fillEllipse(15.5, 21, 14, 5.4, rgb('#3f8f3a'));
  fillEllipse(15.5, 20, 13.4, 4.6, rgb('#63bd47'));
  fillEllipse(15.5, 18.6, 11.6, 2.6, rgb('#86d958'));
  // Soil patch.
  fillEllipse(15.5, 20.6, 6.4, 2, rgb('#80522f'));
  fillEllipse(15.5, 20.2, 5.4, 1.4, rgb('#9a663c'));
  // Sprout: stem, two leaves, a small bud.
  fillRect(15, 14, 2, 7, rgb('#2f7a38'));
  fillRect(16, 14, 1, 7, rgb('#3f8f3a'));
  fillEllipse(12, 13.6, 3, 1.8, rgb('#5cc44a'));
  fillEllipse(12.6, 13, 2, 1, rgb('#5cc44a'));
  fillEllipse(19.4, 12.4, 3.2, 1.9, rgb('#5cc44a'));
  fillEllipse(19, 11.8, 2.1, 1.1, rgb('#9be86a'));
  fillRect(15, 11, 2, 3, rgb('#4fa33c'));
  fillEllipse(15.6, 10.4, 1.6, 1.4, rgb('#b8f08a'));
  // Tiny flower.
  fillRect(9, 20, 2, 1, rgb('#ffd66b'));
  fillRect(24, 20, 1, 2, rgb('#ff9ac0'));
  if (maskable) {
    // Small corner marks so the icon still reads well inside the safe zone.
    fillRect(3, 3, 2, 2, rgb('#ffffff'));
  }
  return grid;
}

function render(grid, size) {
  const out = Buffer.alloc(size * size * 4);
  const scale = size / N;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const c = grid[Math.floor(y / scale) * N + Math.floor(x / scale)];
      const i = (y * size + x) * 4;
      out[i] = Math.round(c[0]);
      out[i + 1] = Math.round(c[1]);
      out[i + 2] = Math.round(c[2]);
      out[i + 3] = 255;
    }
  }
  return out;
}

const targets = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
];
for (const t of targets) {
  const png = encodePng(t.size, t.size, render(drawIcon(t.maskable), t.size));
  writeFileSync(join(outDir, t.name), png);
  console.log(`${t.name}: ${png.length} bytes`);
}
