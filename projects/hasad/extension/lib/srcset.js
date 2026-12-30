// srcset parsing: https://html.spec.whatwg.org/multipage/images.html#parsing-a-srcset-attribute
import { resolveUrl } from './url.js';

/** Parse the descriptor part of one srcset candidate ("800w" or "2x"). */
export function parseDescriptor(descriptor) {
  const result = { width: null, density: null };
  if (!descriptor) return result;
  for (const token of String(descriptor).toLowerCase().split(/\s+/)) {
    let match = /^(\d+)w$/.exec(token);
    if (match) {
      const width = Number(match[1]);
      if (width > 0) result.width = width;
      continue;
    }
    match = /^(\d*\.?\d+)x$/.exec(token);
    if (match) {
      const density = Number(match[1]);
      if (density > 0) result.density = density;
    }
  }
  return result;
}

/**
 * Parse a srcset value into absolute candidates.
 * Handles URLs with commas, double/single/no quotes around nothing (srcset has
 * no quotes) and descriptors in any order.
 * @returns {{url: string, width: number|null, density: number|null, descriptor: string}[]}
 */
export function parseSrcset(srcset, baseUrl) {
  const out = [];
  if (!srcset) return out;
  const text = String(srcset);
  const length = text.length;
  let i = 0;
  while (i < length) {
    while (i < length && /[\s,]/.test(text[i])) i += 1;
    if (i >= length) break;
    const urlStart = i;
    while (i < length && !/\s/.test(text[i])) i += 1;
    let url = text.slice(urlStart, i);
    let descriptor = '';
    if (url.endsWith(',')) {
      // A URL that ends with a comma has no descriptor.
      url = url.replace(/,+$/, '');
    } else {
      while (i < length && /\s/.test(text[i])) i += 1;
      const descriptorStart = i;
      while (i < length && text[i] !== ',') i += 1;
      descriptor = text.slice(descriptorStart, i).trim();
    }
    const resolved = resolveUrl(url, baseUrl);
    if (!resolved) continue;
    const { width, density } = parseDescriptor(descriptor);
    out.push({
      url: resolved,
      width,
      density: width ? null : (density ?? 1),
      descriptor,
    });
  }
  return out;
}

/**
 * Pick the biggest candidate from a srcset value. Width descriptors win over
 * density descriptors. Returns null when nothing is usable.
 */
export function pickLargestFromSrcset(srcset, baseUrl) {
  const candidates = parseSrcset(srcset, baseUrl);
  let best = null;
  let bestScore = -1;
  for (const candidate of candidates) {
    // Width descriptors are real pixels. Density descriptors only say how much
    // bigger than the base image a file is, so they rank below width ones.
    const score = candidate.width
      ? 1e9 + candidate.width
      : (candidate.density ?? 1) * 1000;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** Convenience: the URL of the biggest srcset candidate, or null. */
export function largestSrcsetUrl(srcset, baseUrl) {
  return pickLargestFromSrcset(srcset, baseUrl)?.url ?? null;
}
