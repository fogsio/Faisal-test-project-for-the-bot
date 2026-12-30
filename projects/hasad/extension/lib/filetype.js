// Image type detection: MIME header, URL extension and magic bytes.

export const TYPE_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tif: 'image/tiff',
};

const MIME_TYPE = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-ms-bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/tiff': 'tif',
};

/** Normalise anything (".JPEG", "image/jpeg; charset=x", "jpeg") to a short type. */
export function normalizeType(value) {
  const v = String(value || '').toLowerCase().replace(/^\./, '').split(';')[0].trim();
  if (!v) return '';
  if (MIME_TYPE[v]) return MIME_TYPE[v];
  if (v === 'jpeg' || v === 'jpe' || v === 'jfif') return 'jpg';
  if (v === 'svg+xml') return 'svg';
  if (v === 'tiff') return 'tif';
  if (v === 'x-icon' || v === 'vnd.microsoft.icon') return 'ico';
  if (TYPE_MIME[v]) return v;
  return v;
}

export function extFromUrl(url) {
  try {
    const match = /\.([a-z0-9]{2,5})$/i.exec(new URL(String(url)).pathname);
    return match ? normalizeType(match[1]) : '';
  } catch {
    return '';
  }
}

export function mimeForType(type) {
  return TYPE_MIME[normalizeType(type)] || 'application/octet-stream';
}

function startsWith(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function ascii(text) {
  return Array.from(text, (ch) => ch.charCodeAt(0));
}

/** Guess the image type from the first bytes. Returns '' when unknown. */
export function sniffImageType(bytes) {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length < 4) return '';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'gif';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'webp';
  if (startsWith(bytes, [0x42, 0x4d])) return 'bmp';
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return 'ico';
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return 'tif';
  if (startsWith(bytes, ascii('ftyp'), 4)) {
    const brand = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0);
    if (brand === 'avif' || brand === 'avis') return 'avif';
  }
  // SVG is text. Look at the first 1024 bytes only.
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 1024)))
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return 'svg';
  return '';
}

/** True when the bytes look like an HTML/JSON/text document rather than an image. */
export function looksLikeTextDocument(bytes) {
  if (!bytes || !bytes.length) return false;
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<head') || head.startsWith('<body') || head.startsWith('{"') || head.startsWith('[{');
}

/**
 * Decide the file type of a downloaded resource.
 * Priority: magic bytes, then Content-Type header, then URL extension.
 * @returns {{type: string, mime: string}}
 */
export function detectImageType({ bytes, mime, url } = {}) {
  const sniffed = bytes ? sniffImageType(bytes) : '';
  const header = String(mime || '').split(';')[0].trim().toLowerCase();
  const fromMime = MIME_TYPE[header] || '';
  const fromUrl = url ? extFromUrl(url) : '';
  const type = sniffed || fromMime || fromUrl || '';
  return { type, mime: TYPE_MIME[type] || header || 'application/octet-stream' };
}
