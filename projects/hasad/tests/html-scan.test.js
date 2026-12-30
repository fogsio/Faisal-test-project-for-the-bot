import { describe, expect, it } from 'vitest';
import { scanHtml, parseHtml, decodeEntities, LAZY_SRC_ATTRS, LAZY_SRCSET_ATTRS, BACKGROUND_ATTRS } from '../extension/lib/html-scan.js';

const BASE = 'https://example.com/blog/post/';

const PAGE = `<!doctype html>
<html lang="ar">
<head>
  <meta charset="utf-8">
  <meta property="og:image" content="/og/cover.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:image" content="https://cdn.example.com/tw.png">
  <meta name="description" content="not an image">
  <link rel="image_src" href="//cdn.example.com/link.jpg">
  <link rel="stylesheet" href="style.css">
  <style>
    .hero { background: #111 url('/css/hero.jpg') no-repeat; }
    .x { background-image: url("https://cdn.example.com/css2.png"); }
    @media (min-width: 700px) { .y { background: url(bg3.webp); } }
  </style>
  <script>var template = '<img src="/should-not-scan.jpg">';</script>
</head>
<body>
  <img src="images/a.jpg" alt="صورة أ" width="800" height="600">
  <img src="images/small.jpg" srcset="images/small.jpg 320w, images/big.jpg 1280w, images/mid.jpg 800w" sizes="100vw" alt="كبيرة">
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="images/lazy.jpg" data-lazy-srcset="images/lazy-400.jpg 400w, images/lazy-1200.jpg 1200w" alt="كسولة">
  <picture>
    <source type="image/webp" srcset="images/pic-400.webp 400w, images/pic-1000.webp 1000w">
    <source srcset="images/pic-700.jpg 700w">
    <img src="images/pic-fallback.jpg" alt="إطار">
  </picture>
  <svg width="200" height="100"><image href="images/svg-a.png" width="100" height="50"/><image xlink:href="images/svg-b.png"/></svg>
  <div style="background-image:url('images/inline.jpg'); color: red"></div>
  <div data-bg="images/databg.jpg"></div>
  <div data-background="url(images/databg2.jpg)"></div>
  <img data-original="images/original.jpg" alt="أصلية">
  <img data-bgset="images/bgset-300.jpg 300w, images/bgset-900.jpg 900w" alt="خلفية">
  <a href="images/not-image-link.jpg">رابط</a>
  <input type="image" src="images/input.png">
  <template><img src="images/template.jpg"></template>
  <noscript><img src="images/noscript.jpg" alt="بدون جافاسكربت"></noscript>
  <img src="images/a.jpg" alt="مكررة">
  <img src="/img/entity.png?x=1&amp;y=2" alt="entity">
</body>
</html>`;

function byUrl(images) {
  return new Map(images.map((image) => [image.url, image]));
}

describe('decodeEntities', () => {
  it('decodes named, decimal and hex entities', () => {
    expect(decodeEntities('a&amp;b')).toBe('a&b');
    expect(decodeEntities('&lt;x&gt; &quot;q&quot; &#39;s&#39;')).toBe('<x> "q" \'s\'');
    expect(decodeEntities('&#1589;&#x0648;')).toBe('صو');
    expect(decodeEntities('&unknown; &amp;')).toBe('&unknown; &');
    expect(decodeEntities('plain')).toBe('plain');
    expect(decodeEntities('')).toBe('');
  });
});

describe('parseHtml', () => {
  it('reads tags, attributes and skips comments and script bodies', () => {
    const { tags, styles } = parseHtml('<div id="a" class=\'b c\' data-x=1 hidden><!-- <img src="comment.png"> --><script>if (a < b) {}</script><style>p{color:red}</style><img src="ok.png"></div>');
    expect(tags.filter((t) => !t.closing).map((t) => t.tag)).toEqual(['div', 'img']);
    expect(tags[0].attrs).toMatchObject({ id: 'a', class: 'b c', 'data-x': '1', hidden: '' });
    expect(tags[1].attrs.src).toBe('ok.png');
    expect(styles).toEqual(['p{color:red}']);
  });

  it('does not confuse "<" inside text with a tag', () => {
    const { tags } = parseHtml('<p>3 < 4 and 5 > 2</p><img src="a.png">');
    expect(tags.filter((t) => !t.closing).map((t) => t.tag)).toEqual(['p', 'img']);
  });
});

describe('scanHtml', () => {
  const images = scanHtml(PAGE, BASE);
  const map = byUrl(images);

  it('finds images from every supported source', () => {
    expect(images.length).toBeGreaterThan(10);
    for (const url of [
      'https://example.com/og/cover.jpg',
      'https://cdn.example.com/tw.png',
      'https://cdn.example.com/link.jpg',
      'https://example.com/css/hero.jpg',
      'https://cdn.example.com/css2.png',
      'https://example.com/blog/post/bg3.webp',
      'https://example.com/blog/post/images/a.jpg',
      'https://example.com/blog/post/images/big.jpg',
      'https://example.com/blog/post/images/lazy.jpg',
      'https://example.com/blog/post/images/lazy-1200.jpg',
      'https://example.com/blog/post/images/pic-1000.webp',
      'https://example.com/blog/post/images/svg-a.png',
      'https://example.com/blog/post/images/svg-b.png',
      'https://example.com/blog/post/images/inline.jpg',
      'https://example.com/blog/post/images/databg.jpg',
      'https://example.com/blog/post/images/databg2.jpg',
      'https://example.com/blog/post/images/original.jpg',
      'https://example.com/blog/post/images/bgset-900.jpg',
      'https://example.com/blog/post/images/noscript.jpg',
      'https://example.com/img/entity.png?x=1&y=2',
    ]) {
      expect(map.has(url), url).toBe(true);
    }
  });

  it('picks only the largest srcset candidate of an <img>', () => {
    expect(map.has('https://example.com/blog/post/images/big.jpg')).toBe(true);
    expect(map.get('https://example.com/blog/post/images/big.jpg')).toMatchObject({ source: 'srcset', width: 1280, alt: 'كبيرة' });
    expect(map.has('https://example.com/blog/post/images/small.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/mid.jpg')).toBe(false);
  });

  it('picks the largest <picture> source and skips its fallback src', () => {
    expect(map.has('https://example.com/blog/post/images/pic-1000.webp')).toBe(true);
    expect(map.get('https://example.com/blog/post/images/pic-1000.webp').source).toBe('picture');
    expect(map.has('https://example.com/blog/post/images/pic-400.webp')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/pic-700.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/pic-fallback.jpg')).toBe(false);
  });

  it('reads lazy-load attributes and srcset variants', () => {
    expect(map.get('https://example.com/blog/post/images/lazy.jpg')).toMatchObject({ source: 'lazy', alt: 'كسولة' });
    expect(map.get('https://example.com/blog/post/images/lazy-1200.jpg')).toMatchObject({ source: 'lazy', width: 1200 });
    expect(map.has('https://example.com/blog/post/images/lazy-400.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/original.jpg')).toBe(true);
    expect(map.get('https://example.com/blog/post/images/bgset-900.jpg')).toMatchObject({ source: 'lazy', width: 900 });
    expect(map.has('https://example.com/blog/post/images/bgset-300.jpg')).toBe(false);
    // The data: placeholder must never become a candidate.
    expect(images.some((image) => image.url.startsWith('data:'))).toBe(false);
  });

  it('reads CSS background images from style blocks, inline styles and data attributes', () => {
    expect(map.get('https://example.com/css/hero.jpg').source).toBe('stylesheet');
    expect(map.get('https://cdn.example.com/css2.png').source).toBe('stylesheet');
    expect(map.get('https://example.com/blog/post/bg3.webp').source).toBe('stylesheet');
    expect(map.get('https://example.com/blog/post/images/inline.jpg').source).toBe('inline-style');
    expect(map.get('https://example.com/blog/post/images/databg.jpg').source).toBe('background');
    expect(map.get('https://example.com/blog/post/images/databg2.jpg').source).toBe('background');
  });

  it('reads SVG <image> elements and meta tags with og dimensions', () => {
    expect(map.get('https://example.com/blog/post/images/svg-a.png')).toMatchObject({ source: 'svg', width: 100, height: 50 });
    expect(map.get('https://example.com/blog/post/images/svg-b.png')).toMatchObject({ source: 'svg', width: null, height: null });
    expect(map.get('https://example.com/og/cover.jpg')).toMatchObject({ source: 'meta', width: 1200, height: 630 });
    expect(map.get('https://cdn.example.com/tw.png')).toMatchObject({ source: 'meta', width: null, height: null });
    expect(map.get('https://cdn.example.com/link.jpg').source).toBe('meta');
  });

  it('keeps img alt text and declared size', () => {
    expect(map.get('https://example.com/blog/post/images/a.jpg')).toMatchObject({ source: 'img', alt: 'صورة أ', width: 800, height: 600 });
  });

  it('deduplicates URLs and keeps the first non-empty alt', () => {
    expect(map.get('https://example.com/blog/post/images/a.jpg').alt).toBe('صورة أ');
    const occurrences = images.filter((image) => image.url.endsWith('/images/a.jpg'));
    expect(occurrences).toHaveLength(1);
    const dupes = scanHtml('<img src="x.png"><img src="x.png" alt="ثاني">', BASE);
    expect(dupes).toEqual([{ url: 'https://example.com/blog/post/x.png', source: 'img', alt: 'ثاني', width: null, height: null }]);
  });

  it('does not scan scripts, comments, templates, links or input[type=image]', () => {
    expect(map.has('https://example.com/should-not-scan.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/template.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/not-image-link.jpg')).toBe(false);
    expect(map.has('https://example.com/blog/post/images/input.png')).toBe(false);
  });

  it('scans <noscript> fallbacks and decodes entities in URLs', () => {
    expect(map.has('https://example.com/blog/post/images/noscript.jpg')).toBe(true);
    expect(map.has('https://example.com/img/entity.png?x=1&y=2')).toBe(true);
  });

  it('uses the lazy attribute instead of the placeholder src and its size attributes', () => {
    const result = scanHtml('<img src="placeholder.gif" width="1000" height="700" data-src="images/real.jpg" alt="حقيقية">', BASE);
    expect(result).toEqual([
      { url: 'https://example.com/blog/post/images/real.jpg', source: 'lazy', alt: 'حقيقية', width: null, height: null },
    ]);
  });

  it('returns nothing without a base URL for relative paths', () => {
    expect(scanHtml('<img src="a.png"><div style="background:url(b.png)"></div>', undefined)).toEqual([]);
    expect(scanHtml('<img src="https://cdn.example.com/a.png">', undefined)).toHaveLength(1);
  });

  it('handles empty input', () => {
    expect(scanHtml('', BASE)).toEqual([]);
    expect(scanHtml(null, BASE)).toEqual([]);
  });

  it('covers the exported attribute lists with no duplicates', () => {
    for (const list of [LAZY_SRC_ATTRS, LAZY_SRCSET_ATTRS, BACKGROUND_ATTRS]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
