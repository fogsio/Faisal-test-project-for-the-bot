// Filename building, sanitising and download path helpers.
import { normalizeType, extFromUrl } from './filetype.js';

export const TINY_MAX_SIDE = 64;
export const LARGE_MIN_SIDE = 600;
export const DEFAULT_PATTERN = '{name}';
export const PATTERN_TOKENS = ['{name}', '{index}', '{width}', '{height}', '{site}', '{date}', '{ext}'];
export const MAX_NAME_LENGTH = 80;

const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Make any text safe as a file name on Windows, macOS and Linux.
 * Keeps Arabic and other Unicode letters, replaces illegal characters with "-".
 */
export function sanitizeFilename(input, fallback = 'image') {
  let name = String(input ?? '').normalize('NFKC');
  name = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  name = name.replace(/[\\/:*?"<>|]/g, '-');
  name = name.replace(/\s+/g, '-');
  name = name.replace(/-+/g, '-');
  name = name.replace(/^[.\-\s]+|[.\-\s]+$/g, '');
  const chars = Array.from(name);
  if (chars.length > MAX_NAME_LENGTH) {
    name = chars.slice(0, MAX_NAME_LENGTH).join('').replace(/[.\-\s]+$/g, '');
  }
  if (!name) return fallback;
  if (RESERVED_NAMES.test(name)) name = `${name}_`;
  return name;
}

/** Split the last path segment of a URL into a decoded base name and a type. */
export function fileNameFromUrl(url) {
  try {
    const parsed = new URL(String(url));
    const segment = parsed.pathname.split('/').filter(Boolean).pop() || '';
    let decoded = segment;
    try { decoded = decodeURIComponent(segment); } catch { /* keep raw segment */ }
    const ext = extFromUrl(url);
    let base = decoded;
    if (ext && base.toLowerCase().endsWith(`.${ext}`)) {
      base = base.slice(0, base.length - ext.length - 1);
    } else {
      base = base.replace(/\.[a-z0-9]{2,5}$/i, '');
    }
    return { base, ext };
  } catch {
    return { base: '', ext: '' };
  }
}

/** Short, filesystem-safe version of a site host name ("www.example.com" -> "example.com"). */
export function siteSlug(input) {
  let host = String(input || '').trim().toLowerCase();
  try {
    if (/^https?:\/\//.test(host)) host = new URL(host).hostname;
  } catch { /* use raw text */ }
  host = host.replace(/^www\./, '');
  if (host.includes(':') && !host.startsWith('[')) host = host.split(':')[0]; // drop port
  host = host.replace(/[^a-z0-9.-]+/g, '-').replace(/-+/g, '-').replace(/^[.\-]+|[.\-]+$/g, '');
  return host.slice(0, 60) || 'site';
}

function dateStamp(now) {
  const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Build a final file name (with extension) from a pattern such as
 * "{index}-{name}-{width}x{height}".
 * Tokens: {name} {index} {width} {height} {site} {date} {ext}
 */
export function buildFilename(image, options = {}) {
  const {
    index = 0,
    site = '',
    pattern = DEFAULT_PATTERN,
    ext = '',
    now = new Date(),
  } = options;
  const info = fileNameFromUrl(image?.url || '');
  const type = normalizeType(ext) || normalizeType(image?.type) || info.ext || 'jpg';
  const baseName = sanitizeFilename(info.base, 'image');
  const width = Number(image?.width) > 0 ? String(Math.round(Number(image.width))) : '';
  const height = Number(image?.height) > 0 ? String(Math.round(Number(image.height))) : '';
  const replacements = {
    name: baseName,
    index: String(index + 1).padStart(2, '0'),
    width,
    height,
    site: siteSlug(site),
    date: dateStamp(now),
    ext: type,
  };
  const chosen = String(pattern ?? '').trim() || DEFAULT_PATTERN;
  let name = chosen.replace(/\{([a-z]+)\}/gi, (whole, key) => {
    const value = replacements[key.toLowerCase()];
    return value === undefined ? '' : value;
  });
  if (name.toLowerCase().endsWith(`.${type}`)) {
    name = name.slice(0, name.length - type.length - 1);
  }
  name = sanitizeFilename(name.replace(/-{2,}/g, '-'), 'image');
  if (name.toLowerCase().endsWith(`.${type}`)) name = sanitizeFilename(name.slice(0, name.length - type.length - 1), 'image');
  return `${name}.${type}`;
}

/**
 * Build a path for chrome.downloads.download (relative to the Downloads folder).
 * With subfolder=true: "hasad/<site>/<file>", else "hasad/<file>".
 */
export function buildDownloadPath(filename, options = {}) {
  const { site = '', subfolder = true, root = 'hasad' } = options;
  const parts = [sanitizeFilename(root, 'hasad')];
  if (subfolder && site) parts.push(siteSlug(site));
  parts.push(sanitizeFilename(filename, 'image'));
  return parts.join('/');
}

/** Return a name that is not in `used` yet, adding "-2", "-3"... before the extension. */
export function uniqueFilename(filename, used) {
  const original = String(filename || 'image');
  if (!used || typeof used.has !== 'function') return original;
  if (!used.has(original)) { used.add(original); return original; }
  const dot = original.lastIndexOf('.');
  const stem = dot > 0 ? original.slice(0, dot) : original;
  const ext = dot > 0 ? original.slice(dot) : '';
  for (let n = 2; n < 100000; n += 1) {
    const candidate = `${stem}-${n}${ext}`;
    if (!used.has(candidate)) { used.add(candidate); return candidate; }
  }
  const fallback = `${stem}-${Date.now()}${ext}`;
  used.add(fallback);
  return fallback;
}

/** "hasad-<site>-<date>.zip" style archive name. */
export function zipFileName(site, now = new Date()) {
  const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const stamp = `${dateStamp(date)}-${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
  return `hasad-${siteSlug(site)}-${stamp}.zip`;
}
