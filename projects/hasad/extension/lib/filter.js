// Filtering rules shared by the popup, the fallback page and the unit tests.
import { normalizeType, extFromUrl } from './filetype.js';

export { TINY_MAX_SIDE, LARGE_MIN_SIDE } from './filename.js';
import { TINY_MAX_SIDE, LARGE_MIN_SIDE } from './filename.js';

export const DEFAULT_FILTERS = Object.freeze({
  query: '',
  minWidth: 0,
  minHeight: 0,
  type: '',
  onlyLarge: false,
  hideTiny: true,
});

export function normalizeFilters(filters = {}) {
  const merged = { ...DEFAULT_FILTERS, ...(filters || {}) };
  return {
    query: String(merged.query ?? '').trim().toLowerCase(),
    minWidth: Math.max(0, Math.round(Number(merged.minWidth) || 0)),
    minHeight: Math.max(0, Math.round(Number(merged.minHeight) || 0)),
    type: normalizeType(merged.type),
    onlyLarge: Boolean(merged.onlyLarge),
    hideTiny: Boolean(merged.hideTiny),
  };
}

/** Short type of an image ("jpg", "png", ...), from its type field or URL. */
export function imageType(image) {
  if (!image) return '';
  const explicit = normalizeType(image.type || '');
  if (explicit) return explicit;
  return extFromUrl(image.url || '');
}

function dims(image) {
  const width = Number(image?.width);
  const height = Number(image?.height);
  return {
    width: Number.isFinite(width) && width > 0 ? width : null,
    height: Number.isFinite(height) && height > 0 ? height : null,
  };
}

/**
 * Tiny icons and tracking pixels: both sides known and at most 64 px.
 * Images with unknown size (for example SVG without width/height) are not tiny.
 */
export function isTinyImage(image) {
  const { width, height } = dims(image);
  if (width == null || height == null) return false;
  return width <= TINY_MAX_SIDE && height <= TINY_MAX_SIDE;
}

/** "Only large": both sides known and at least 600 px. */
export function isLargeImage(image, minSide = LARGE_MIN_SIDE) {
  const { width, height } = dims(image);
  if (width == null || height == null) return false;
  return width >= minSide && height >= minSide;
}

function searchText(image) {
  let fileName = '';
  try {
    const segment = new URL(image.url).pathname.split('/').filter(Boolean).pop() || '';
    try { fileName = decodeURIComponent(segment); } catch { fileName = segment; }
  } catch { /* keep empty */ }
  return `${image.alt || ''} ${image.url || ''} ${fileName} ${image.source || ''}`.toLowerCase();
}

function passes(image, f) {
  if (!image || typeof image.url !== 'string') return false;
  if (f.hideTiny && isTinyImage(image)) return false;
  if (f.onlyLarge && !isLargeImage(image)) return false;
  const { width, height } = dims(image);
  if (f.minWidth > 0 && !(width != null && width >= f.minWidth)) return false;
  if (f.minHeight > 0 && !(height != null && height >= f.minHeight)) return false;
  if (f.type && imageType(image) !== f.type) return false;
  if (f.query) {
    const haystack = searchText(image);
    for (const term of f.query.split(/\s+/)) {
      if (term && !haystack.includes(term)) return false;
    }
  }
  return true;
}

/** True when one image passes the filters. */
export function matchesFilters(image, filters = {}) {
  return passes(image, normalizeFilters(filters));
}

/** Keep only the images that pass the filters, in their original order. */
export function filterImages(images, filters = {}) {
  const f = normalizeFilters(filters);
  return Array.from(images || []).filter((image) => passes(image, f));
}

/** Count visible images per short type, for filter menus. */
export function countTypes(images, filters = {}) {
  const f = { ...normalizeFilters(filters), type: '' };
  const counts = {};
  for (const image of Array.from(images || [])) {
    if (!passes(image, f)) continue;
    const type = imageType(image) || 'other';
    counts[type] = (counts[type] || 0) + 1;
  }
  return counts;
}
