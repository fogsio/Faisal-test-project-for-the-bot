// Static HTML image scanner. Parses an HTML string (no browser DOM needed) and
// returns image candidates. The live page scanner in content/scan-page.js uses
// the same rules on the real DOM.
import { resolveUrl } from './url.js';
import { pickLargestFromSrcset, parseSrcset } from './srcset.js';
import { extractBackgroundUrlsFromStyle, parseBackgroundImageUrls } from './css.js';

export const LAZY_SRC_ATTRS = [
  'data-src', 'data-lazy-src', 'data-original', 'data-orig-file', 'data-original-src',
  'data-lazy', 'data-echo', 'data-src-large', 'data-large-src', 'data-large-file',
  'data-full-src', 'data-full', 'data-hi-res-src', 'data-high-res-src', 'data-actualsrc',
  'data-url', 'data-image', 'data-image-url', 'data-zoom-image', 'data-original-image',
  'data-img', 'data-lazyload', 'data-lazy-load',
];

export const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset', 'data-original-srcset', 'data-bgset'];

export const BACKGROUND_ATTRS = [
  'data-bg', 'data-background', 'data-background-image', 'data-bg-src',
  'data-lazy-bg', 'data-lazy-background',
];

export const META_IMAGE_KEYS = new Set([
  'og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src',
]);

const RAW_SKIP_TAGS = new Set(['script', 'textarea', 'title', 'template', 'xmp', 'iframe', 'noembed', 'noframes']);

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/** Decode the HTML entities that appear in attribute values. */
export function decodeEntities(value) {
  if (!value || value.indexOf('&') === -1) return value || '';
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x'
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch { return whole; }
      }
      return whole;
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named ?? whole;
  });
}

/**
 * Tolerant tag tokenizer. Returns start/self-closing tags with attributes and
 * the text of every <style> block. Comments, doctype and script bodies are
 * skipped.
 */
export function parseHtml(html) {
  const text = String(html ?? '');
  const lower = text.toLowerCase();
  const tags = [];
  const styles = [];
  let i = 0;
  const length = text.length;

  while (i < length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;

    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      i = end === -1 ? length : end + 3;
      continue;
    }
    if (text[lt + 1] === '!' || text[lt + 1] === '?') {
      const end = text.indexOf('>', lt + 2);
      i = end === -1 ? length : end + 1;
      continue;
    }
    const head = /^<(\/?)([a-zA-Z][\w:-]*)/.exec(text.slice(lt, lt + 80));
    if (!head) { i = lt + 1; continue; }

    const isEnd = head[1] === '/';
    const tag = head[2].toLowerCase();
    let j = lt + head[0].length;
    const attrs = Object.create(null);
    let selfClosing = false;

    while (j < length) {
      while (j < length && /\s/.test(text[j])) j += 1;
      if (j >= length) break;
      if (text[j] === '>') { j += 1; break; }
      if (text[j] === '/' && text[j + 1] === '>') { selfClosing = true; j += 2; break; }
      if (text[j] === '/') { j += 1; continue; }
      const nameStart = j;
      while (j < length && !/[\s=/>]/.test(text[j])) j += 1;
      const name = text.slice(nameStart, j).toLowerCase();
      if (!name) { j += 1; continue; }
      while (j < length && /\s/.test(text[j])) j += 1;
      let value = '';
      if (text[j] === '=') {
        j += 1;
        while (j < length && /\s/.test(text[j])) j += 1;
        const quote = text[j];
        if (quote === '"' || quote === "'") {
          j += 1;
          const valueStart = j;
          while (j < length && text[j] !== quote) j += 1;
          value = text.slice(valueStart, j);
          if (j < length) j += 1;
        } else {
          const valueStart = j;
          while (j < length && !/[\s>]/.test(text[j])) j += 1;
          value = text.slice(valueStart, j);
        }
      }
      if (!(name in attrs)) attrs[name] = decodeEntities(value);
    }

    if (!isEnd && tag === 'style') {
      const close = lower.indexOf('</style', j);
      const end = close === -1 ? length : close;
      styles.push(text.slice(j, end));
      const gt = close === -1 ? -1 : text.indexOf('>', close);
      i = gt === -1 ? length : gt + 1;
      continue;
    }
    if (!isEnd && RAW_SKIP_TAGS.has(tag)) {
      const close = lower.indexOf(`</${tag}`, j);
      if (close === -1) { i = length; continue; }
      const gt = text.indexOf('>', close);
      i = gt === -1 ? length : gt + 1;
      continue;
    }
    tags.push({ tag, attrs, selfClosing, closing: isEnd });
    i = j;
  }

  return { tags, styles };
}

function positiveNumber(value) {
  const number = Number(String(value ?? '').trim().replace(/px$/i, ''));
  return Number.isFinite(number) && number > 0 ? number : null;
}

function addCandidate(map, url, meta) {
  if (!url) return;
  const existing = map.get(url);
  if (!existing) {
    map.set(url, { url, source: meta.source || 'img', alt: meta.alt || '', width: meta.width ?? null, height: meta.height ?? null });
    return;
  }
  if (!existing.alt && meta.alt) existing.alt = meta.alt;
  if (existing.width == null && meta.width != null) existing.width = meta.width;
  if (existing.height == null && meta.height != null) existing.height = meta.height;
}

/**
 * Scan an HTML string for image candidates.
 * Finds <img> (src, srcset, lazy attributes), <picture> sources, CSS
 * background images (inline styles and <style> blocks), SVG <image>, and
 * og:image / twitter:image meta tags.
 *
 * @param {string} html
 * @param {string} baseUrl absolute URL used to resolve relative paths
 * @returns {{url:string, source:string, alt:string, width:number|null, height:number|null}[]}
 */
export function scanHtml(html, baseUrl) {
  const { tags, styles } = parseHtml(html);
  const map = new Map();

  // og:image:width / og:image:height apply to meta image candidates.
  let metaWidth = null;
  let metaHeight = null;
  for (const { tag, attrs } of tags) {
    if (tag !== 'meta') continue;
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (key === 'og:image:width') metaWidth = positiveNumber(attrs.content);
    if (key === 'og:image:height') metaHeight = positiveNumber(attrs.content);
  }

  const handleSrcset = (srcset, meta) => {
    const best = pickLargestFromSrcset(srcset, baseUrl);
    if (best) {
      addCandidate(map, best.url, {
        ...meta,
        width: meta.width ?? best.width ?? null,
      });
    }
  };

  // Inside <picture>, the <img> src/srcset is only a fallback for browsers
  // that do not support the picture sources. All <source> candidates of one
  // picture are collected and the biggest one becomes the single candidate.
  const pictureCandidates = [];

  for (const { tag, attrs, closing } of tags) {
    if (closing) {
      if (tag === 'picture') pictureCandidates.length = 0;
      continue;
    }
    const alt = (attrs.alt || attrs.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);

    if (tag === 'img') {
      const attrWidth = positiveNumber(attrs.width);
      const attrHeight = positiveNumber(attrs.height);
      // Lazy-load attributes hold the real image; src/srcset is then only a
      // placeholder (often a 1x1 pixel or a loading spinner).
      const lazyFound = [];
      for (const name of LAZY_SRCSET_ATTRS) {
        if (!attrs[name]) continue;
        const best = pickLargestFromSrcset(attrs[name], baseUrl);
        if (best) lazyFound.push({ url: best.url, width: best.width ?? null });
      }
      for (const name of LAZY_SRC_ATTRS) {
        if (!attrs[name]) continue;
        const lazy = resolveUrl(attrs[name], baseUrl);
        if (lazy) lazyFound.push({ url: lazy, width: null });
      }
      const hasLazy = lazyFound.length > 0;

      const fromPicture = pictureCandidates.length > 0;
      if (fromPicture) {
        let best = null;
        for (const candidate of pictureCandidates) {
          const score = candidate.width ? 1e9 + candidate.width : (candidate.density ?? 1) * 1000;
          if (!best || score > best.score) best = { candidate, score };
        }
        if (best) {
          addCandidate(map, best.candidate.url, {
            source: 'picture',
            alt,
            width: best.candidate.width ?? attrWidth,
            height: attrHeight,
          });
        }
        pictureCandidates.length = 0;
      } else if (!hasLazy) {
        const primary = pickLargestFromSrcset(attrs.srcset, baseUrl);
        if (primary) {
          addCandidate(map, primary.url, {
            source: 'srcset',
            alt,
            width: primary.width ?? attrWidth,
            height: attrHeight,
          });
        } else {
          const src = resolveUrl(attrs.src, baseUrl);
          if (src) addCandidate(map, src, { source: 'img', alt, width: attrWidth, height: attrHeight });
        }
      }

      for (const lazy of lazyFound) {
        addCandidate(map, lazy.url, { source: 'lazy', alt, width: lazy.width, height: null });
      }
      for (const name of BACKGROUND_ATTRS) {
        if (!attrs[name]) continue;
        const urls = /url\(/i.test(attrs[name])
          ? parseBackgroundImageUrls(attrs[name], baseUrl)
          : [resolveUrl(attrs[name], baseUrl)].filter(Boolean);
        for (const url of urls) addCandidate(map, url, { source: 'background', alt, width: null, height: null });
      }
    } else if (tag === 'source') {
      const type = (attrs.type || '').toLowerCase();
      if (type && !type.startsWith('image/')) continue; // video/audio sources
      if (!attrs.srcset) continue;
      pictureCandidates.push(...parseSrcset(attrs.srcset, baseUrl));
    } else if (tag === 'image') {
      // SVG <image href="..."> / <image xlink:href="...">
      const href = attrs.href || attrs['xlink:href'] || attrs.src;
      const url = resolveUrl(href, baseUrl);
      if (url) {
        addCandidate(map, url, {
          source: 'svg',
          alt: alt || attrs['aria-label'] || '',
          width: positiveNumber(attrs.width),
          height: positiveNumber(attrs.height),
        });
      }
    } else if (tag === 'meta') {
      const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
      if (!META_IMAGE_KEYS.has(key)) continue;
      const url = resolveUrl(attrs.content, baseUrl);
      if (url) {
        addCandidate(map, url, {
          source: 'meta',
          alt: attrs.alt || '',
          width: key.startsWith('og:') ? metaWidth : null,
          height: key.startsWith('og:') ? metaHeight : null,
        });
      }
    } else if (tag === 'link') {
      const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
      if (!rel.includes('image_src')) continue;
      const url = resolveUrl(attrs.href, baseUrl);
      if (url) addCandidate(map, url, { source: 'meta', alt: '', width: null, height: null });
    }

    // Inline style and background data attributes work on any element.
    if (tag !== 'img' && attrs.style) {
      for (const url of extractBackgroundUrlsFromStyle(attrs.style, baseUrl)) {
        addCandidate(map, url, { source: 'inline-style', alt, width: null, height: null });
      }
    }
    if (tag !== 'img') {
      for (const name of BACKGROUND_ATTRS) {
        if (!attrs[name]) continue;
        const urls = /url\(/i.test(attrs[name])
          ? parseBackgroundImageUrls(attrs[name], baseUrl)
          : [resolveUrl(attrs[name], baseUrl)].filter(Boolean);
        for (const url of urls) addCandidate(map, url, { source: 'background', alt, width: null, height: null });
      }
    }
  }

  for (const styleText of styles) {
    for (const url of extractBackgroundUrlsFromStyle(styleText, baseUrl)) {
      addCandidate(map, url, { source: 'stylesheet', alt: '', width: null, height: null });
    }
  }

  return Array.from(map.values());
}
