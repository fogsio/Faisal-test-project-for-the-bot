// Small ZIP writer (stored entries, no compression) with UTF-8 names.
// No dependencies, no remote code. Output follows APPNOTE.TXT for a plain zip.

const encoder = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function toBytes(data) {
  if (typeof data === 'string') return encoder.encode(data);
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new TypeError('zip entry data must be a string, Uint8Array, ArrayBuffer or view');
}

/** CRC-32 (IEEE 802.3, polynomial 0xEDB88320). */
export function crc32(data) {
  const bytes = toBytes(data);
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  let year = d.getUTCFullYear();
  if (year < 1980) year = 1980;
  if (year > 2107) year = 2107;
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (Math.floor(d.getUTCSeconds() / 2));
  const day = ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

/** Turn any string into a safe zip entry path ("a/b.png"). */
export function normalizeEntryName(name, index = 0) {
  const safe = String(name ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => segment.replace(/[\u0000-\u001f]/g, '').trim())
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/');
  return safe || `image-${index + 1}`;
}

/**
 * Create a zip archive from entries.
 * @param {{name:string, data:Uint8Array|ArrayBuffer|string, date?:Date}[]} entries
 * @param {{now?: Date}} [options]
 * @returns {Uint8Array}
 */
export function createZip(entries, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const items = Array.from(entries || []).map((entry, index) => {
    const name = normalizeEntryName(entry.name, index);
    const nameBytes = encoder.encode(name);
    const data = toBytes(entry.data ?? new Uint8Array(0));
    const stamp = dosDateTime(entry.date || now);
    return { nameBytes, data, crc: crc32(data), time: stamp.time, date: stamp.date };
  });

  if (items.length > 0xffff) throw new RangeError('Too many entries for a zip archive');
  let localSize = 0;
  let centralSize = 0;
  for (const item of items) {
    localSize += 30 + item.nameBytes.length + item.data.length;
    centralSize += 46 + item.nameBytes.length;
  }
  const total = localSize + centralSize + 22;
  if (total > 0xffffffff) throw new RangeError('Archive is too large for a zip without zip64');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;
  const localOffsets = [];

  for (const item of items) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);          // local file header signature
    view.setUint16(offset + 4, 20, true);              // version needed
    view.setUint16(offset + 6, 0x0800, true);          // flags: UTF-8 names
    view.setUint16(offset + 8, 0, true);               // method: stored
    view.setUint16(offset + 10, item.time, true);
    view.setUint16(offset + 12, item.date, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.data.length, true);
    view.setUint32(offset + 22, item.data.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);              // extra field length
    out.set(item.nameBytes, offset + 30);
    out.set(item.data, offset + 30 + item.nameBytes.length);
    offset += 30 + item.nameBytes.length + item.data.length;
  }

  const centralStart = offset;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    view.setUint32(offset, 0x02014b50, true);          // central directory signature
    view.setUint16(offset + 4, 20, true);              // version made by
    view.setUint16(offset + 6, 20, true);              // version needed
    view.setUint16(offset + 8, 0x0800, true);          // flags: UTF-8 names
    view.setUint16(offset + 10, 0, true);              // method: stored
    view.setUint16(offset + 12, item.time, true);
    view.setUint16(offset + 14, item.date, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.data.length, true);
    view.setUint32(offset + 24, item.data.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);              // extra length
    view.setUint16(offset + 32, 0, true);              // comment length
    view.setUint16(offset + 34, 0, true);              // disk number start
    view.setUint16(offset + 36, 0, true);              // internal attributes
    view.setUint32(offset + 38, 0, true);              // external attributes
    view.setUint32(offset + 42, localOffsets[i], true); // local header offset
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }
  const centralEnd = offset;

  view.setUint32(offset, 0x06054b50, true);            // end of central directory
  view.setUint16(offset + 4, 0, true);                 // this disk
  view.setUint16(offset + 6, 0, true);                 // disk with central directory
  view.setUint16(offset + 8, items.length, true);      // entries on this disk
  view.setUint16(offset + 10, items.length, true);     // total entries
  view.setUint32(offset + 12, centralEnd - centralStart, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true);                // comment length

  return out;
}

/** Base64 encode bytes in chunks (used for data: URLs sent to chrome.downloads). */
export function bytesToBase64(bytes) {
  const data = toBytes(bytes);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode.apply(null, data.subarray(i, i + chunk));
  }
  return btoa(binary);
}
