import { describe, expect, it } from 'vitest';
import { normalizeType, extFromUrl, mimeForType, sniffImageType, detectImageType, looksLikeTextDocument } from '../extension/lib/filetype.js';

const bytes = (...values) => new Uint8Array(values);
const text = (value) => new TextEncoder().encode(value);

describe('normalizeType', () => {
  it('maps MIME types, extensions and variants to one short type', () => {
    expect(normalizeType('image/jpeg')).toBe('jpg');
    expect(normalizeType('IMAGE/JPEG; charset=binary')).toBe('jpg');
    expect(normalizeType('.JPEG')).toBe('jpg');
    expect(normalizeType('jpeg')).toBe('jpg');
    expect(normalizeType('image/svg+xml')).toBe('svg');
    expect(normalizeType('svg+xml')).toBe('svg');
    expect(normalizeType('image/vnd.microsoft.icon')).toBe('ico');
    expect(normalizeType('tiff')).toBe('tif');
    expect(normalizeType('webp')).toBe('webp');
    expect(normalizeType('')).toBe('');
    expect(normalizeType(null)).toBe('');
  });
});

describe('extFromUrl', () => {
  it('reads the extension from the path only', () => {
    expect(extFromUrl('https://site.test/a/photo.JPG?x=1.png')).toBe('jpg');
    expect(extFromUrl('https://site.test/a/photo.jpeg#frag')).toBe('jpg');
    expect(extFromUrl('https://site.test/a/photo')).toBe('');
    expect(extFromUrl('https://site.test/a/file.png.html')).toBe('html');
    expect(extFromUrl('nonsense')).toBe('');
  });
});

describe('mimeForType', () => {
  it('returns standard MIME types', () => {
    expect(mimeForType('jpg')).toBe('image/jpeg');
    expect(mimeForType('PNG')).toBe('image/png');
    expect(mimeForType('svg')).toBe('image/svg+xml');
    expect(mimeForType('nope')).toBe('application/octet-stream');
  });
});

describe('sniffImageType', () => {
  it('recognises PNG, JPEG, GIF, WebP, BMP, ICO, TIFF and AVIF signatures', () => {
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toBe('png');
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('jpg');
    expect(sniffImageType(text('GIF89a......'))).toBe('gif');
    expect(sniffImageType(text('GIF87a......'))).toBe('gif');
    const webp = new Uint8Array(16);
    webp.set(text('RIFF'), 0); webp.set(text('WEBP'), 8);
    expect(sniffImageType(webp)).toBe('webp');
    expect(sniffImageType(bytes(0x42, 0x4d, 1, 2, 3, 4))).toBe('bmp');
    expect(sniffImageType(bytes(0, 0, 1, 0, 1, 0))).toBe('ico');
    expect(sniffImageType(bytes(0x49, 0x49, 0x2a, 0x00, 8, 0))).toBe('tif');
    const avif = new Uint8Array(16);
    avif.set(text('ftyp'), 4); avif.set(text('avif'), 8);
    expect(sniffImageType(avif)).toBe('avif');
  });

  it('recognises SVG text', () => {
    expect(sniffImageType(text('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('svg');
    expect(sniffImageType(text('  <svg viewBox="0 0 10 10">'))).toBe('svg');
  });

  it('returns an empty string for unknown or short data', () => {
    expect(sniffImageType(bytes(1, 2))).toBe('');
    expect(sniffImageType(text('<html><body>no</body></html>'))).toBe('');
    expect(sniffImageType(text('{"error":"nope"}'))).toBe('');
    expect(sniffImageType(null)).toBe('');
  });
});

describe('detectImageType', () => {
  it('prefers magic bytes over a wrong header or URL', () => {
    const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    expect(detectImageType({ bytes: png, mime: 'application/octet-stream', url: 'https://x.test/a.jpg' })).toEqual({ type: 'png', mime: 'image/png' });
  });

  it('uses the header, then the URL, when bytes are unknown', () => {
    expect(detectImageType({ bytes: bytes(1, 2, 3, 4, 5), mime: 'image/webp; charset=binary', url: 'https://x.test/a.jpg' })).toEqual({ type: 'webp', mime: 'image/webp' });
    expect(detectImageType({ mime: 'application/octet-stream', url: 'https://x.test/a.GIF' })).toEqual({ type: 'gif', mime: 'image/gif' });
    expect(detectImageType({ url: 'https://x.test/a' })).toEqual({ type: '', mime: 'application/octet-stream' });
  });
});

describe('looksLikeTextDocument', () => {
  it('detects HTML and JSON error pages', () => {
    expect(looksLikeTextDocument(text('<!DOCTYPE html><html>'))).toBe(true);
    expect(looksLikeTextDocument(text('  <html><body>403</body></html>'))).toBe(true);
    expect(looksLikeTextDocument(text('{"error":"forbidden"}'))).toBe(true);
    expect(looksLikeTextDocument(text('[{"a":1}]'))).toBe(true);
    expect(looksLikeTextDocument(bytes(0x89, 0x50, 0x4e, 0x47))).toBe(false);
    expect(looksLikeTextDocument(new Uint8Array(0))).toBe(false);
  });
});
