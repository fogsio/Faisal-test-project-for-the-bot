import { describe, expect, it } from 'vitest';
import { parseBackgroundImageUrls, extractBackgroundUrlsFromStyle } from '../extension/lib/css.js';

const BASE = 'https://example.com/css/page.html';

describe('parseBackgroundImageUrls', () => {
  it('reads quoted, single-quoted and bare url() values', () => {
    expect(parseBackgroundImageUrls('url("a.png")', BASE)).toEqual(['https://example.com/css/a.png']);
    expect(parseBackgroundImageUrls("url('b c.jpg')", BASE)).toEqual(['https://example.com/css/b%20c.jpg']);
    expect(parseBackgroundImageUrls('URL( https://cdn.example.net/d.webp )', BASE)).toEqual(['https://cdn.example.net/d.webp']);
    expect(parseBackgroundImageUrls('url(/root/e.png)', BASE)).toEqual(['https://example.com/root/e.png']);
  });

  it('reads several layers and ignores gradients', () => {
    const value = 'linear-gradient(rgba(0,0,0,.4), transparent), url(one.jpg), radial-gradient(red, blue), url("two.png")';
    expect(parseBackgroundImageUrls(value, BASE)).toEqual([
      'https://example.com/css/one.jpg',
      'https://example.com/css/two.png',
    ]);
  });

  it('deduplicates repeated URLs', () => {
    expect(parseBackgroundImageUrls('url(a.png), url("a.png")', BASE)).toEqual(['https://example.com/css/a.png']);
  });

  it('ignores data: and other unusable URLs', () => {
    expect(parseBackgroundImageUrls('url("data:image/svg+xml;utf8,<svg></svg>")', BASE)).toEqual([]);
    expect(parseBackgroundImageUrls('none', BASE)).toEqual([]);
    expect(parseBackgroundImageUrls('', BASE)).toEqual([]);
    expect(parseBackgroundImageUrls(null, BASE)).toEqual([]);
  });

  it('handles escaped quotes inside a URL', () => {
    expect(parseBackgroundImageUrls('url("a\\"b.png")', BASE)).toEqual(['https://example.com/css/a%22b.png']);
  });
});

describe('extractBackgroundUrlsFromStyle', () => {
  it('reads background and background-image declarations from inline styles', () => {
    const style = "color: red; background-image: url('/img/x.png'); background: #000 url(y.png) no-repeat center/cover";
    expect(extractBackgroundUrlsFromStyle(style, BASE)).toEqual([
      'https://example.com/img/x.png',
      'https://example.com/css/y.png',
    ]);
  });

  it('does not break on semicolons inside a data: URL', () => {
    const style = "background: url('data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>') no-repeat; background-image: url(after.png)";
    expect(extractBackgroundUrlsFromStyle(style, BASE)).toEqual(['https://example.com/css/after.png']);
  });

  it('ignores url() in non-background properties', () => {
    const style = 'cursor: url(cur.cur), auto; list-style-image: url(bullet.png); color: blue';
    expect(extractBackgroundUrlsFromStyle(style, BASE)).toEqual([]);
  });

  it('reads declarations inside <style> blocks', () => {
    const css = `
      .hero { background: #123 url('/hero.jpg') center/cover no-repeat; }
      .card::before { background-image: url("cards/card.webp"); }
      @media (min-width: 800px) { .wide { background-image: url(wide.png); } }
      p { color: #333; }
    `;
    expect(extractBackgroundUrlsFromStyle(css, BASE)).toEqual([
      'https://example.com/hero.jpg',
      'https://example.com/css/cards/card.webp',
      'https://example.com/css/wide.png',
    ]);
  });

  it('handles var() fallback values and multiple layers', () => {
    const style = 'background-image: linear-gradient(black, white), url(first.png), url(second.png);';
    expect(extractBackgroundUrlsFromStyle(style, BASE)).toEqual([
      'https://example.com/css/first.png',
      'https://example.com/css/second.png',
    ]);
  });

  it('returns an empty list for empty input', () => {
    expect(extractBackgroundUrlsFromStyle('', BASE)).toEqual([]);
    expect(extractBackgroundUrlsFromStyle(undefined, BASE)).toEqual([]);
  });
});
