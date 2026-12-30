// Hasad live page scanner. Classic script (injected with chrome.scripting).
// It walks the real DOM so it sees computed CSS background images and real
// image sizes. The popup calls globalThis.__hasadScanPage(options).
(() => {
  'use strict';

  const VERSION = 3;
  const MAX_CANDIDATES = 1000;
  const PRELOAD_BUDGET_MS = 12000;
  const PRELOAD_TIMEOUT_MS = 3000;

  const LAZY_SRC = [
    'data-src', 'data-lazy-src', 'data-original', 'data-orig-file', 'data-original-src',
    'data-lazy', 'data-echo', 'data-src-large', 'data-large-src', 'data-large-file',
    'data-full-src', 'data-full', 'data-hi-res-src', 'data-high-res-src', 'data-actualsrc',
    'data-url', 'data-image', 'data-image-url', 'data-zoom-image', 'data-original-image',
    'data-img', 'data-lazyload', 'data-lazy-load',
  ];
  const LAZY_SRCSET = ['data-srcset', 'data-lazy-srcset', 'data-original-srcset', 'data-bgset'];
  const BG_ATTRS = ['data-bg', 'data-background', 'data-background-image', 'data-bg-src', 'data-lazy-bg', 'data-lazy-background'];
  const META_KEYS = new Set(['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']);
  const NON_HTTP = /^(data|blob|javascript|mailto|tel|about|file|filesystem|chrome|chrome-extension|edge|moz-extension|view-source):/i;
  const URL_TOKEN = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]*))\s*\)/gi;

  function resolveUrl(input, base) {
    if (input == null) return null;
    const raw = String(input).trim();
    if (!raw || raw[0] === '#' || NON_HTTP.test(raw)) return null;
    try {
      const url = new URL(raw, base);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function parseSrcset(srcset, base) {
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
        url = url.replace(/,+$/, '');
      } else {
        while (i < length && /\s/.test(text[i])) i += 1;
        const dStart = i;
        while (i < length && text[i] !== ',') i += 1;
        descriptor = text.slice(dStart, i).trim();
      }
      const resolved = resolveUrl(url, base);
      if (!resolved) continue;
      let width = null;
      let density = null;
      for (const token of descriptor.toLowerCase().split(/\s+/)) {
        let m = /^(\d+)w$/.exec(token);
        if (m && Number(m[1]) > 0) { width = Number(m[1]); continue; }
        m = /^(\d*\.?\d+)x$/.exec(token);
        if (m && Number(m[1]) > 0) density = Number(m[1]);
      }
      out.push({ url: resolved, width, density: width ? null : (density ?? 1) });
    }
    return out;
  }

  function scoreCandidate(candidate) {
    return candidate.width ? 1e9 + candidate.width : (candidate.density ?? 1) * 1000;
  }

  function pickLargest(srcset, base) {
    let best = null;
    for (const candidate of parseSrcset(srcset, base)) {
      if (!best || scoreCandidate(candidate) > scoreCandidate(best)) best = candidate;
    }
    return best;
  }

  function bgUrls(value, base) {
    const out = [];
    if (!value) return out;
    URL_TOKEN.lastIndex = 0;
    let match;
    while ((match = URL_TOKEN.exec(value))) {
      const raw = (match[1] ?? match[2] ?? match[3] ?? '').replace(/\\(["'()\\ ])/g, '$1');
      const resolved = resolveUrl(raw, base);
      if (resolved && !out.includes(resolved)) out.push(resolved);
    }
    return out;
  }

  function positiveNumber(value) {
    const number = Number(String(value ?? '').trim().replace(/px$/i, ''));
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function cleanAlt(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  function preloadDims(url, timeoutMs) {
    return new Promise((resolve) => {
      const probe = new Image();
      let settled = false;
      const finish = (width, height) => {
        if (settled) return;
        settled = true;
        probe.onload = null;
        probe.onerror = null;
        resolve({ width: width || null, height: height || null });
      };
      probe.onload = () => finish(probe.naturalWidth, probe.naturalHeight);
      probe.onerror = () => finish(null, null);
      probe.decoding = 'async';
      probe.src = url;
      setTimeout(() => finish(null, null), timeoutMs);
    });
  }

  async function runPool(items, limit, worker) {
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        await worker(items[index], index);
      }
    });
    await Promise.all(runners);
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  function detectLoginWall(images) {
    const large = images.filter((image) => image.width && image.height && image.width >= 300 && image.height >= 200).length;
    if (large > 0) return null;
    const visiblePassword = Array.from(document.querySelectorAll('input[type="password"]')).some(isVisible);
    const where = `${location.hostname}${location.pathname}`.toLowerCase();
    const urlWords = /(^|[./_-])(login|log-in|signin|sign-in|auth|oauth|register|account\/login)([./_-]|$)/.test(where);
    const headingText = Array.from(document.querySelectorAll('h1, h2')).slice(0, 6)
      .map((el) => (el.textContent || '').trim().toLowerCase()).join(' ');
    const text = `${document.title || ''} ${headingText}`.toLowerCase();
    const loginWords = /(sign\s*in|log\s*in|login|تسجيل\s*الدخول|تسجيل\s*دخول|الدخول\s*إلى\s*حسابك|إلى\s*حسابك|كلمة\s*المرور|كلمة\s*السر)/.test(text);
    if (visiblePassword && (urlWords || loginWords)) return 'password-form';
    if (visiblePassword && document.querySelectorAll('input[type="password"]').length > 0) return 'password-form';
    if (urlWords) return 'login-url';
    if (loginWords && /(login|signin|sign-in|دخول|الدخول)/.test(text)) return 'login-title';
    return null;
  }

  async function scanPage(options = {}) {
    const base = document.baseURI;
    const byUrl = new Map();

    const add = (rawUrl, meta) => {
      const url = resolveUrl(rawUrl, base);
      if (!url) return null;
      const existing = byUrl.get(url);
      if (existing) {
        if (!existing.alt && meta.alt) existing.alt = meta.alt;
        if (existing.width == null && meta.width != null) existing.width = meta.width;
        if (existing.height == null && meta.height != null) existing.height = meta.height;
        if (meta.verified) existing.verified = true;
        return existing;
      }
      const candidate = {
        url,
        source: meta.source || 'img',
        alt: meta.alt || '',
        width: meta.width ?? null,
        height: meta.height ?? null,
        verified: Boolean(meta.verified),
      };
      byUrl.set(url, candidate);
      return candidate;
    };

    // 1. Meta tags: og:image, twitter:image and <link rel="image_src">.
    let metaWidth = null;
    let metaHeight = null;
    for (const meta of document.querySelectorAll('meta[property], meta[name], meta[itemprop]')) {
      const key = (meta.getAttribute('property') || meta.getAttribute('name') || meta.getAttribute('itemprop') || '').toLowerCase();
      if (key === 'og:image:width') metaWidth = positiveNumber(meta.content);
      if (key === 'og:image:height') metaHeight = positiveNumber(meta.content);
    }
    for (const meta of document.querySelectorAll('meta[property], meta[name], meta[itemprop]')) {
      const key = (meta.getAttribute('property') || meta.getAttribute('name') || meta.getAttribute('itemprop') || '').toLowerCase();
      if (!META_KEYS.has(key)) continue;
      add(meta.content, {
        source: 'meta',
        alt: cleanAlt(meta.getAttribute('data-alt') || ''),
        width: key.startsWith('og:') ? metaWidth : null,
        height: key.startsWith('og:') ? metaHeight : null,
      });
    }
    for (const link of document.querySelectorAll('link[rel~="image_src" i]')) {
      add(link.getAttribute('href'), { source: 'meta' });
    }

    // 2. <img> (with srcset, <picture> sources and lazy attributes).
    for (const img of Array.from(document.images)) {
      const alt = cleanAlt(img.getAttribute('alt') || img.getAttribute('title') || '');
      const attrWidth = positiveNumber(img.getAttribute('width'));
      const attrHeight = positiveNumber(img.getAttribute('height'));
      const naturalWidth = img.naturalWidth || 0;
      const naturalHeight = img.naturalHeight || 0;
      const currentSrc = img.currentSrc || '';
      const ownSrcset = img.getAttribute('srcset') || '';

      let best = null;
      let sourceKind = 'img';
      const picture = img.closest('picture');
      if (picture) {
        for (const source of picture.querySelectorAll('source')) {
          const type = (source.getAttribute('type') || '').toLowerCase();
          if (type && type.indexOf('image/') !== 0) continue;
          const srcset = source.getAttribute('srcset') || source.getAttribute('data-srcset');
          if (!srcset) continue;
          const candidate = pickLargest(srcset, base);
          if (candidate && (!best || scoreCandidate(candidate) > scoreCandidate(best))) {
            best = candidate;
            sourceKind = 'picture';
          }
        }
      }
      if (ownSrcset) {
        const candidate = pickLargest(ownSrcset, base);
        if (candidate && (!best || scoreCandidate(candidate) > scoreCandidate(best))) {
          best = candidate;
          sourceKind = 'srcset';
        }
      }

      if (best) {
        const isCurrent = currentSrc && best.url === currentSrc;
        let width = best.width ?? null;
        let height = null;
        let verified = false;
        if (isCurrent && naturalWidth > 0 && naturalHeight > 0) {
          verified = true;
          if (best.width) {
            // The width descriptor is the real pixel width. Browsers report
            // naturalWidth/naturalHeight density-corrected for srcset images,
            // so the height comes from the aspect ratio instead.
            height = Math.round((best.width * naturalHeight) / naturalWidth);
          } else {
            const density = best.density || 1;
            width = Math.round(naturalWidth * density);
            height = Math.round(naturalHeight * density);
          }
        }
        if (width == null) width = attrWidth;
        if (height == null) height = attrHeight;
        add(best.url, { source: sourceKind, alt, width, height, verified });
      } else {
        const src = resolveUrl(img.getAttribute('src') || currentSrc, base);
        if (src) {
          add(src, {
            source: 'img',
            alt,
            width: naturalWidth > 0 ? naturalWidth : attrWidth,
            height: naturalHeight > 0 ? naturalHeight : attrHeight,
            verified: naturalWidth > 0,
          });
        }
      }

      for (const name of LAZY_SRCSET) {
        const value = img.getAttribute(name);
        if (!value) continue;
        const candidate = pickLargest(value, base);
        if (candidate) add(candidate.url, { source: 'lazy', alt, width: candidate.width ?? null, height: null });
      }
      for (const name of LAZY_SRC) {
        const value = img.getAttribute(name);
        if (value) add(value, { source: 'lazy', alt });
      }
      for (const name of BG_ATTRS) {
        const value = img.getAttribute(name);
        if (!value) continue;
        const urls = value.indexOf('url(') !== -1 ? bgUrls(value, base) : [value];
        for (const url of urls) add(url, { source: 'background', alt });
      }
    }

    // 3. SVG <image href / xlink:href>.
    for (const el of Array.from(document.querySelectorAll('image'))) {
      const href = el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || el.getAttribute('xlink:href');
      if (!href) continue;
      // SVG width/height attributes are the display box, not the pixel size of
      // the linked image. Leave them empty so the preload step measures it.
      add(href, {
        source: 'svg',
        alt: cleanAlt(el.getAttribute('aria-label') || ''),
        width: null,
        height: null,
      });
    }

    // 4. CSS background images from computed styles (inline styles and style sheets).
    if (document.body) {
      const elements = document.body.querySelectorAll('*');
      const max = Math.min(elements.length, 6000);
      for (let i = 0; i < max; i += 1) {
        const el = elements[i];
        if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') continue;
        let bg = '';
        try { bg = getComputedStyle(el).backgroundImage; } catch { continue; }
        if (!bg || bg === 'none' || bg.indexOf('url(') === -1) continue;
        for (const url of bgUrls(bg, base)) add(url, { source: 'background' });
      }
    }

    // 5. Data attributes that hold a background image.
    for (const el of Array.from(document.querySelectorAll('[data-bg], [data-background], [data-background-image], [data-bg-src], [data-lazy-bg], [data-lazy-background]'))) {
      for (const name of BG_ATTRS) {
        const value = el.getAttribute(name);
        if (!value) continue;
        const urls = value.indexOf('url(') !== -1 ? bgUrls(value, base) : [value];
        for (const url of urls) add(url, { source: 'background' });
      }
    }

    // 6. Measure unknown sizes by preloading the images (real pixel size).
    const deadline = Date.now() + (Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : PRELOAD_BUDGET_MS);
    const unknown = Array.from(byUrl.values()).filter((c) => c.width == null || c.height == null).slice(0, 400);
    await runPool(unknown, 10, async (candidate) => {
      if (Date.now() > deadline) return;
      const dims = await preloadDims(candidate.url, PRELOAD_TIMEOUT_MS);
      if (dims.width) {
        candidate.width = dims.width;
        candidate.height = dims.height;
        candidate.verified = true;
      }
    });

    const all = Array.from(byUrl.values());
    const images = all.slice(0, MAX_CANDIDATES);
    const loginReason = detectLoginWall(all);

    return {
      url: location.href,
      title: document.title || '',
      site: location.hostname,
      images,
      totalFound: all.length,
      truncated: all.length > MAX_CANDIDATES,
      needsLogin: Boolean(loginReason),
      loginReason: loginReason || '',
      scannedAt: Date.now(),
      version: VERSION,
    };
  }

  globalThis.__hasadScanPage = scanPage;
})();
