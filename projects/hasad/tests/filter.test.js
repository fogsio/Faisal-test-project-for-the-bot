import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS, normalizeFilters, filterImages, matchesFilters,
  isTinyImage, isLargeImage, imageType, countTypes, TINY_MAX_SIDE, LARGE_MIN_SIDE,
} from '../extension/lib/filter.js';

const IMAGES = [
  { url: 'https://site.test/a/photo-1600x1000.jpg', alt: 'غروب الشمس', width: 1600, height: 1000, source: 'img' },
  { url: 'https://site.test/a/medium-800x600.png', alt: 'بطاقة', width: 800, height: 600, source: 'srcset' },
  { url: 'https://site.test/icons/icon-32x32.png', alt: 'أيقونة', width: 32, height: 32, source: 'img' },
  { url: 'https://site.test/track/pixel.gif', alt: '', width: 1, height: 1, source: 'img' },
  { url: 'https://site.test/a/vector.svg', alt: 'شعار المتجه', width: null, height: null, source: 'meta' },
  { url: 'https://site.test/a/animated.webp', alt: 'رسوم متحركة', width: 500, height: 700, source: 'background' },
  { url: 'https://site.test/a/broken-700x500.png', alt: 'صورة مفقودة', width: 700, height: 500, source: 'img' },
];

const urls = (list) => list.map((image) => image.url.split('/').pop());

describe('normalizeFilters', () => {
  it('fills defaults', () => {
    expect(normalizeFilters()).toEqual(DEFAULT_FILTERS);
    expect(DEFAULT_FILTERS.hideTiny).toBe(true);
    expect(DEFAULT_FILTERS.onlyLarge).toBe(false);
  });

  it('coerces strings, negative numbers and mixed-case types', () => {
    const f = normalizeFilters({ query: '  غروب  ', minWidth: '900', minHeight: '-5', type: 'JPEG', onlyLarge: 'yes', hideTiny: 0 });
    expect(f).toEqual({ query: 'غروب', minWidth: 900, minHeight: 0, type: 'jpg', onlyLarge: true, hideTiny: false });
  });
});

describe('tiny and large heuristics', () => {
  it('treats icons and tracking pixels up to 64px as tiny', () => {
    expect(TINY_MAX_SIDE).toBe(64);
    expect(isTinyImage({ width: 1, height: 1 })).toBe(true);
    expect(isTinyImage({ width: 64, height: 64 })).toBe(true);
    expect(isTinyImage({ width: 64, height: 10 })).toBe(true);
    expect(isTinyImage({ width: 65, height: 65 })).toBe(false);
    expect(isTinyImage({ width: 65, height: 10 })).toBe(false);
    expect(isTinyImage({ width: null, height: null })).toBe(false);
    expect(isTinyImage({ width: 0, height: 0 })).toBe(false);
    expect(isTinyImage({})).toBe(false);
  });

  it('treats images of at least 600px on both sides as large', () => {
    expect(LARGE_MIN_SIDE).toBe(600);
    expect(isLargeImage({ width: 600, height: 600 })).toBe(true);
    expect(isLargeImage({ width: 599, height: 600 })).toBe(false);
    expect(isLargeImage({ width: 1600, height: 900 })).toBe(true);
    expect(isLargeImage({ width: null, height: 900 })).toBe(false);
    expect(isLargeImage({ width: 1200, height: 500 })).toBe(false);
  });
});

describe('imageType', () => {
  it('prefers the explicit type and falls back to the URL extension', () => {
    expect(imageType({ url: 'https://x.test/a.bin', type: 'image/webp' })).toBe('webp');
    expect(imageType({ url: 'https://x.test/a.JPEG?size=2' })).toBe('jpg');
    expect(imageType({ url: 'https://x.test/a' })).toBe('');
    expect(imageType(null)).toBe('');
  });
});

describe('filterImages', () => {
  it('hides tiny icons and tracking pixels by default', () => {
    expect(urls(filterImages(IMAGES, {}))).toEqual([
      'photo-1600x1000.jpg', 'medium-800x600.png', 'vector.svg', 'animated.webp', 'broken-700x500.png',
    ]);
    expect(urls(filterImages(IMAGES, { hideTiny: false }))).toHaveLength(7);
  });

  it('filters by type', () => {
    expect(urls(filterImages(IMAGES, { type: 'png' }))).toEqual(['medium-800x600.png', 'broken-700x500.png']);
    expect(urls(filterImages(IMAGES, { type: 'PNG', hideTiny: false }))).toEqual(['medium-800x600.png', 'icon-32x32.png', 'broken-700x500.png']);
    expect(urls(filterImages(IMAGES, { type: 'webp' }))).toEqual(['animated.webp']);
    expect(urls(filterImages(IMAGES, { type: 'svg' }))).toEqual(['vector.svg']);
    expect(filterImages(IMAGES, { type: 'avif' })).toEqual([]);
  });

  it('filters by minimum width and height and drops images with unknown size', () => {
    expect(urls(filterImages(IMAGES, { minWidth: 800 }))).toEqual(['photo-1600x1000.jpg', 'medium-800x600.png']);
    expect(urls(filterImages(IMAGES, { minHeight: 700 }))).toEqual(['photo-1600x1000.jpg', 'animated.webp']);
    expect(urls(filterImages(IMAGES, { minWidth: 100, minHeight: 600 }))).toEqual([
      'photo-1600x1000.jpg', 'medium-800x600.png', 'animated.webp',
    ]);
  });

  it('applies the "only large" filter', () => {
    expect(urls(filterImages(IMAGES, { onlyLarge: true }))).toEqual(['photo-1600x1000.jpg', 'medium-800x600.png']);
    expect(urls(filterImages(IMAGES, { onlyLarge: true, hideTiny: false }))).toEqual(['photo-1600x1000.jpg', 'medium-800x600.png']);
  });

  it('searches alt text, URL, file name and source', () => {
    expect(urls(filterImages(IMAGES, { query: 'غروب' }))).toEqual(['photo-1600x1000.jpg']);
    expect(urls(filterImages(IMAGES, { query: 'ANIMATED' }))).toEqual(['animated.webp']);
    expect(urls(filterImages(IMAGES, { query: 'medium 800x600' }))).toEqual(['medium-800x600.png']);
    expect(urls(filterImages(IMAGES, { query: 'srcset' }))).toEqual(['medium-800x600.png']);
    expect(urls(filterImages(IMAGES, { query: 'بطاقة' }))).toEqual(['medium-800x600.png']);
    expect(filterImages(IMAGES, { query: 'لا يوجد' })).toEqual([]);
  });

  it('combines several filters', () => {
    expect(urls(filterImages(IMAGES, { query: 'صورة', minWidth: 600, type: 'png' }))).toEqual(['broken-700x500.png']);
    expect(filterImages(IMAGES, { type: 'jpg', onlyLarge: true, minWidth: 1700 })).toEqual([]);
  });

  it('works with empty input and rejects junk entries', () => {
    expect(filterImages([], {})).toEqual([]);
    expect(filterImages(null, {})).toEqual([]);
    expect(filterImages([null, {}, { url: 42 }], { hideTiny: false })).toEqual([]);
  });
});

describe('matchesFilters', () => {
  it('checks one image with raw options', () => {
    expect(matchesFilters(IMAGES[0], { minWidth: '1000' })).toBe(true);
    expect(matchesFilters(IMAGES[2], {})).toBe(false);
    expect(matchesFilters(IMAGES[2], { hideTiny: false })).toBe(true);
  });
});

describe('countTypes', () => {
  it('counts visible images per type, ignoring the type filter itself', () => {
    expect(countTypes(IMAGES, {})).toEqual({ jpg: 1, png: 2, svg: 1, webp: 1 });
    expect(countTypes(IMAGES, { hideTiny: false, type: 'png' })).toEqual({ jpg: 1, png: 3, gif: 1, svg: 1, webp: 1 });
    expect(countTypes(IMAGES, { minWidth: 1500 })).toEqual({ jpg: 1 });
  });
});
