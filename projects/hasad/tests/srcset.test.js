import { describe, expect, it } from 'vitest';
import { parseDescriptor, parseSrcset, pickLargestFromSrcset, largestSrcsetUrl } from '../extension/lib/srcset.js';

const BASE = 'https://example.com/gallery/';

describe('parseDescriptor', () => {
  it('reads width and density descriptors', () => {
    expect(parseDescriptor('800w')).toEqual({ width: 800, density: null });
    expect(parseDescriptor('2x')).toEqual({ width: null, density: 2 });
    expect(parseDescriptor('1.5x')).toEqual({ width: null, density: 1.5 });
    expect(parseDescriptor('')).toEqual({ width: null, density: null });
    expect(parseDescriptor('bogus')).toEqual({ width: null, density: null });
    expect(parseDescriptor('0w')).toEqual({ width: null, density: null });
  });
});

describe('parseSrcset', () => {
  it('parses width candidates and resolves URLs', () => {
    const list = parseSrcset('small.jpg 320w, /img/mid.jpg 800w, https://cdn.example.net/big.jpg 1600w', BASE);
    expect(list.map((c) => c.url)).toEqual([
      'https://example.com/gallery/small.jpg',
      'https://example.com/img/mid.jpg',
      'https://cdn.example.net/big.jpg',
    ]);
    expect(list.map((c) => c.width)).toEqual([320, 800, 1600]);
    expect(list.every((c) => c.density === null)).toBe(true);
  });

  it('parses density candidates and defaults to 1x', () => {
    const list = parseSrcset('a.jpg, b.jpg 2x, c.jpg 1.5x', BASE);
    expect(list.map((c) => [c.url.split('/').pop(), c.density])).toEqual([
      ['a.jpg', 1], ['b.jpg', 2], ['c.jpg', 1.5],
    ]);
    expect(list.every((c) => c.width === null)).toBe(true);
  });

  it('handles newlines, tabs and extra spaces', () => {
    const list = parseSrcset('\n  a.jpg   400w ,\n\t b.jpg\t900w\n', BASE);
    expect(list.map((c) => c.width)).toEqual([400, 900]);
  });

  it('handles commas inside URLs', () => {
    const list = parseSrcset(
      'https://cdn.example.com/w_100,h_200/photo.jpg 100w, https://cdn.example.com/w_800,h_600/photo.jpg 800w',
      BASE,
    );
    expect(list).toHaveLength(2);
    expect(list[1].url).toBe('https://cdn.example.com/w_800,h_600/photo.jpg');
    expect(list[1].width).toBe(800);
  });

  it('handles a URL that ends with a comma and has no descriptor', () => {
    const list = parseSrcset('a.jpg, b.jpg 2x', BASE);
    expect(list[0]).toMatchObject({ url: 'https://example.com/gallery/a.jpg', density: 1, width: null });
  });

  it('skips unusable entries', () => {
    const list = parseSrcset('data:image/gif;base64,AAAA 1x, real.jpg 2x, , ,', BASE);
    expect(list.map((c) => c.url)).toEqual(['https://example.com/gallery/real.jpg']);
  });

  it('returns an empty list for empty input', () => {
    expect(parseSrcset('', BASE)).toEqual([]);
    expect(parseSrcset(null, BASE)).toEqual([]);
  });
});

describe('pickLargestFromSrcset', () => {
  it('picks the widest candidate regardless of order', () => {
    expect(pickLargestFromSrcset('a.jpg 800w, b.jpg 1600w, c.jpg 1200w, d.jpg 400w', BASE).url)
      .toBe('https://example.com/gallery/b.jpg');
    expect(pickLargestFromSrcset('a.jpg 800w, b.jpg 1200w, c.jpg 600w', BASE).width).toBe(1200);
  });

  it('picks the highest density when only density descriptors are used', () => {
    expect(pickLargestFromSrcset('a.jpg 1x, b.jpg 3x, c.jpg 2x', BASE).url)
      .toBe('https://example.com/gallery/b.jpg');
  });

  it('prefers width descriptors over density descriptors', () => {
    // 2x scores 2000; a 100w candidate is still a real pixel width and wins.
    expect(pickLargestFromSrcset('tiny.jpg 100w, retina.jpg 2x', BASE).url)
      .toBe('https://example.com/gallery/tiny.jpg');
  });

  it('returns null when nothing is usable', () => {
    expect(pickLargestFromSrcset('', BASE)).toBeNull();
    expect(pickLargestFromSrcset(null, BASE)).toBeNull();
    expect(largestSrcsetUrl('data:image/png;base64,AAAA 2x', BASE)).toBeNull();
  });

  it('resolves relative URLs against the page base', () => {
    expect(largestSrcsetUrl('../big.png 1400w', 'https://example.com/a/b/page.html')).toBe('https://example.com/a/big.png');
  });
});
