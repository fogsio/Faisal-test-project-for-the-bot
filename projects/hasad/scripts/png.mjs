// Tiny dependency-free PNG writer used for generated test images and icons.
// All images are generated from code; nothing is copied from anywhere.
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/**
 * Encode an RGB PNG. `paint(x, y, width, height)` returns [r, g, b].
 */
export function encodePng(width, height, paint) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0; // filter: none
    offset += 1;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = paint(x, y, width, height);
      raw[offset] = clamp(r);
      raw[offset + 1] = clamp(g);
      raw[offset + 2] = clamp(b);
      offset += 3;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;  // bit depth
  header[9] = 2;  // colour type: truecolour RGB
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

const PALETTES = [
  [228, 132, 58],
  [64, 148, 118],
  [86, 122, 198],
  [188, 88, 138],
  [206, 172, 66],
  [56, 164, 186],
  [150, 110, 70],
  [110, 96, 190],
];

/** Deterministic, visibly different test image for a variant number. */
export function testImage(width, height, variant = 0) {
  const base = PALETTES[((variant % PALETTES.length) + PALETTES.length) % PALETTES.length];
  return encodePng(width, height, (x, y, w, h) => {
    const u = x / Math.max(1, w - 1);
    const v = y / Math.max(1, h - 1);
    // Corner squares make orientation and aspect ratio easy to see in screenshots.
    if ((u < 0.22 && v < 0.22) || (u > 0.78 && v > 0.78)) return [246, 240, 224];
    const band = ((Math.floor(u * 6) + Math.floor(v * 4)) % 2 === 0 ? 22 : -14);
    const r = base[0] * (0.55 + 0.45 * v) + band + 28 * (1 - u);
    const g = base[1] * (0.62 + 0.38 * u) + band;
    const b = base[2] * (0.5 + 0.5 * (1 - v)) - band;
    return [r, g, b];
  });
}
