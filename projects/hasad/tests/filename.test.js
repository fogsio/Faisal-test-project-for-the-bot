import { describe, expect, it } from 'vitest';
import {
  sanitizeFilename, fileNameFromUrl, siteSlug, buildFilename, buildDownloadPath,
  uniqueFilename, zipFileName, DEFAULT_PATTERN, MAX_NAME_LENGTH,
} from '../extension/lib/filename.js';

describe('sanitizeFilename', () => {
  it('keeps Arabic and spaces become dashes', () => {
    expect(sanitizeFilename('صورة رائعة (1).jpg')).toBe('صورة-رائعة-(1).jpg');
    expect(sanitizeFilename('  hello   world  ')).toBe('hello-world');
  });

  it('replaces every character that is illegal on common file systems', () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j.png')).toBe('a-b-c-d-e-f-g-h-i-j.png');
    expect(sanitizeFilename('a\u0000b\u001fc\u007fd.png')).toBe('abcd.png');
  });

  it('strips leading and trailing dots, dashes and spaces', () => {
    expect(sanitizeFilename('.hidden.')).toBe('hidden');
    expect(sanitizeFilename('---name---')).toBe('name');
    expect(sanitizeFilename('...')).toBe('image');
  });

  it('falls back on empty input and protects reserved Windows names', () => {
    expect(sanitizeFilename('')).toBe('image');
    expect(sanitizeFilename(null)).toBe('image');
    expect(sanitizeFilename('   ', 'بديل')).toBe('بديل');
    expect(sanitizeFilename('CON')).toBe('CON_');
    expect(sanitizeFilename('nul')).toBe('nul_');
    expect(sanitizeFilename('console')).toBe('console');
  });

  it('normalises Unicode and limits the length', () => {
    expect(sanitizeFilename('ＡＢＣ.png')).toBe('ABC.png'); // full-width letters
    const long = 'a'.repeat(200) + '.png';
    const safe = sanitizeFilename(long);
    expect(Array.from(safe).length).toBe(MAX_NAME_LENGTH);
    expect(safe).toBe('a'.repeat(MAX_NAME_LENGTH));
  });

  it('collapses repeated dashes', () => {
    expect(sanitizeFilename('a - - b.png')).toBe('a-b.png');
  });
});

describe('fileNameFromUrl', () => {
  it('decodes the last path segment and splits the extension', () => {
    expect(fileNameFromUrl('https://site.test/a/%D8%B5%D9%88%D8%B1%D8%A9%20%D9%83%D8%A8%D9%8A%D8%B1%D8%A9.JPG')).toEqual({ base: 'صورة كبيرة', ext: 'jpg' });
    expect(fileNameFromUrl('https://site.test/a/photo.png?w=200#x')).toEqual({ base: 'photo', ext: 'png' });
    expect(fileNameFromUrl('https://site.test/a/photo.jpeg')).toEqual({ base: 'photo', ext: 'jpg' });
    expect(fileNameFromUrl('https://site.test/a/no-extension')).toEqual({ base: 'no-extension', ext: '' });
    expect(fileNameFromUrl('https://site.test/')).toEqual({ base: '', ext: '' });
    expect(fileNameFromUrl('not a url')).toEqual({ base: '', ext: '' });
  });

  it('does not crash on broken percent escapes', () => {
    expect(fileNameFromUrl('https://site.test/a/bad%ZZname.png')).toEqual({ base: 'bad%ZZname', ext: 'png' });
  });
});

describe('siteSlug', () => {
  it('turns a URL or host into a short folder name', () => {
    expect(siteSlug('https://www.Example.com:8443/path?x=1')).toBe('example.com');
    expect(siteSlug('http://127.0.0.1:4189/x')).toBe('127.0.0.1');
    expect(siteSlug('www.site.test')).toBe('site.test');
    expect(siteSlug('sub_domain.site.test')).toBe('sub-domain.site.test');
    expect(siteSlug('')).toBe('site');
    expect(siteSlug('!!!')).toBe('site');
  });
});

describe('buildFilename', () => {
  const image = { url: 'https://site.test/a/photo.png', width: 1280, height: 720 };
  const now = new Date(2026, 11, 30, 9, 30, 0);

  it('uses the URL base name by default', () => {
    expect(DEFAULT_PATTERN).toBe('{name}');
    expect(buildFilename(image)).toBe('photo.png');
    expect(buildFilename({ url: 'https://site.test/' })).toBe('image.jpg');
  });

  it('fills every supported token', () => {
    expect(buildFilename(image, { pattern: '{index}-{name}-{width}x{height}', index: 0 })).toBe('01-photo-1280x720.png');
    expect(buildFilename(image, { pattern: '{index}-{name}-{width}x{height}', index: 11 })).toBe('12-photo-1280x720.png');
    expect(buildFilename(image, { pattern: '{site}_{date}_{name}.{ext}', site: 'https://www.site.test/x', now })).toBe('site.test_2026-12-30_photo.png');
    expect(buildFilename(image, { pattern: '{name}.{ext}', ext: 'WEBP' })).toBe('photo.webp');
    expect(buildFilename(image, { pattern: '{name}-{ext}', ext: 'WEBP' })).toBe('photo-webp.webp');
  });

  it('collapses separators around missing values', () => {
    expect(buildFilename({ url: 'https://site.test/a/photo.jpg' }, { pattern: '{name}-{width}x{height}' })).toBe('photo-x.jpg');
    expect(buildFilename(image, { pattern: '{index}--{name}--{width}', index: 4 })).toBe('05-photo-1280.png');
    expect(buildFilename(image, { pattern: '  ' })).toBe('photo.png');
    expect(buildFilename(image, { pattern: '{unknown}-{name}' })).toBe('photo.png');
  });

  it('sanitises the result and never appends the extension twice', () => {
    expect(buildFilename({ url: 'https://site.test/a/a:b*c.png' }, { pattern: '{name}' })).toBe('a-b-c.png');
    expect(buildFilename(image, { pattern: '{name}.png' })).toBe('photo.png');
    expect(buildFilename(image, { pattern: '../../{name}', site: 'site.test' })).toBe('photo.png');
  });

  it('takes the extension from the type when the URL has none', () => {
    expect(buildFilename({ url: 'https://site.test/image/1234', type: 'image/jpeg' })).toBe('1234.jpg');
    expect(buildFilename({ url: 'https://site.test/image/1234', type: 'webp' })).toBe('1234.webp');
  });
});

describe('buildDownloadPath', () => {
  it('puts files in a folder per site by default', () => {
    expect(buildDownloadPath('photo.png', { site: 'https://www.site.test/a', subfolder: true })).toBe('hasad/site.test/photo.png');
    expect(buildDownloadPath('photo.png', { site: 'site.test', subfolder: false })).toBe('hasad/photo.png');
    expect(buildDownloadPath('photo.png', { site: '', subfolder: true })).toBe('hasad/photo.png');
    expect(buildDownloadPath('../evil.png', { site: 'site.test' })).toBe('hasad/site.test/evil.png');
  });
});

describe('uniqueFilename', () => {
  it('adds a numeric suffix before the extension', () => {
    const used = new Set();
    expect(uniqueFilename('a.png', used)).toBe('a.png');
    expect(uniqueFilename('a.png', used)).toBe('a-2.png');
    expect(uniqueFilename('a.png', used)).toBe('a-3.png');
    expect(uniqueFilename('noext', used)).toBe('noext');
    expect(uniqueFilename('noext', used)).toBe('noext-2');
    expect(Array.from(used)).toEqual(['a.png', 'a-2.png', 'a-3.png', 'noext', 'noext-2']);
  });

  it('works without a set', () => {
    expect(uniqueFilename('a.png')).toBe('a.png');
  });
});

describe('zipFileName', () => {
  it('builds a dated archive name', () => {
    expect(zipFileName('https://www.site.test/x', new Date(2026, 11, 30, 9, 5))).toBe('hasad-site.test-2026-12-30-0905.zip');
    expect(zipFileName('')).toMatch(/^hasad-site-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/);
  });
});
