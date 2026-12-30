import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createZip, crc32, normalizeEntryName, bytesToBase64 } from '../extension/lib/zip.js';
import { readZip } from './helpers/read-zip.js';

const FIXED_DATE = new Date(Date.UTC(2026, 11, 30, 9, 30, 0));

describe('crc32', () => {
  it('matches known test vectors', () => {
    expect(crc32('123456789')).toBe(0xcbf43926);
    expect(crc32('hello')).toBe(0x3610a686);
    expect(crc32('')).toBe(0);
    expect(crc32(new Uint8Array([0, 1, 2, 3]))).toBe(crc32('\u0000\u0001\u0002\u0003'));
  });
});

describe('normalizeEntryName', () => {
  it('removes unsafe segments and backslashes', () => {
    expect(normalizeEntryName('../evil.png')).toBe('evil.png');
    expect(normalizeEntryName('/abs/path.png')).toBe('abs/path.png');
    expect(normalizeEntryName('a\\b\\c.png')).toBe('a/b/c.png');
    expect(normalizeEntryName('./a/./b.png')).toBe('a/b.png');
    expect(normalizeEntryName('')).toBe('image-1');
    expect(normalizeEntryName('   ', 4)).toBe('image-5');
  });
});

describe('createZip', () => {
  it('writes a readable archive with stored entries', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const zip = createZip([
      { name: 'site.test/photo.png', data: png },
      { name: 'site.test/ملف نصي.txt', data: 'مرحباً بالعالم' },
      { name: 'raw.bin', data: new Uint8Array([9, 8, 7]) },
    ], { now: FIXED_DATE });

    expect(zip).toBeInstanceOf(Uint8Array);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);

    const entries = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual(['site.test/photo.png', 'site.test/ملف نصي.txt', 'raw.bin']);
    expect(entries.every((entry) => entry.crcOk)).toBe(true);
    expect(entries.every((entry) => entry.method === 0)).toBe(true);
    expect(entries.every((entry) => (entry.flags & 0x0800) !== 0)).toBe(true);
    expect(Array.from(entries[0].data)).toEqual(Array.from(png));
    expect(new TextDecoder().decode(entries[1].data)).toBe('مرحباً بالعالم');
    expect(Array.from(entries[2].data)).toEqual([9, 8, 7]);
    expect(entries[1].size).toBe(new TextEncoder().encode('مرحباً بالعالم').length);
  });

  it('is deterministic for the same input and date', () => {
    const a = createZip([{ name: 'a.txt', data: 'one' }, { name: 'b.txt', data: 'two' }], { now: FIXED_DATE });
    const b = createZip([{ name: 'a.txt', data: 'one' }, { name: 'b.txt', data: 'two' }], { now: FIXED_DATE });
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('encodes the DOS timestamp from the UTC date', () => {
    const zip = createZip([{ name: 'a.txt', data: 'x' }], { now: FIXED_DATE });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const time = view.getUint16(10, true);
    const date = view.getUint16(12, true);
    expect(time).toBe((9 << 11) | (30 << 5) | (0 >> 1));
    expect(date).toBe(((2026 - 1980) << 9) | (12 << 5) | 30);
  });

  it('writes a valid empty archive', () => {
    const zip = createZip([], { now: FIXED_DATE });
    expect(zip.length).toBe(22);
    expect(readZip(zip)).toEqual([]);
  });

  it('sanitises entry names', () => {
    const zip = createZip([
      { name: '../evil.txt', data: 'x' },
      { name: '/abs/x.txt', data: 'y' },
      { name: 'a\\b.txt', data: 'z' },
    ], { now: FIXED_DATE });
    expect(readZip(zip).map((entry) => entry.name)).toEqual(['evil.txt', 'abs/x.txt', 'a/b.txt']);
  });

  it('keeps duplicate entry names (format allows them)', () => {
    const zip = createZip([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }], { now: FIXED_DATE });
    const entries = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual(['a.txt', 'a.txt']);
    expect(entries.map((entry) => new TextDecoder().decode(entry.data))).toEqual(['1', '2']);
  });

  it('rejects invalid entry data', () => {
    expect(() => createZip([{ name: 'a.txt', data: 12345 }])).toThrow(TypeError);
  });

  it('produces archives that system unzip accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hasad-zip-'));
    try {
      const zip = createZip([
        { name: 'site.test/photo.png', data: new Uint8Array([1, 2, 3, 250, 251, 252]) },
        { name: 'site.test/صورة.txt', data: 'نص عربي' },
      ], { now: FIXED_DATE });
      const file = join(dir, 'test.zip');
      writeFileSync(file, zip);
      let output;
      try {
        output = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
      } catch (error) {
        if (error.code === 'ENOENT') return; // unzip is not installed here
        throw error;
      }
      expect(output).toContain('No errors detected');
      expect(output).toContain('photo.png');
      const listing = execFileSync('unzip', ['-l', file], { encoding: 'utf8' });
      expect(listing).toContain('photo.png');
      expect(listing).toContain('.txt');
      expect(listing).toContain('2 files');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('bytesToBase64', () => {
  it('matches Buffer base64', () => {
    const bytes = new Uint8Array(70000);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = i % 256;
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect(bytesToBase64('abc')).toBe('YWJj');
  });
});
