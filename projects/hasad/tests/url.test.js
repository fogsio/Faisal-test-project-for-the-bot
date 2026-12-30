import { describe, expect, it } from 'vitest';
import { resolveUrl, isHttpUrl, stripHash, hostOf } from '../extension/lib/url.js';

const BASE = 'https://example.com/blog/post/';

describe('resolveUrl', () => {
  it('resolves relative, root-relative and protocol-relative URLs', () => {
    expect(resolveUrl('images/a.png', BASE)).toBe('https://example.com/blog/post/images/a.png');
    expect(resolveUrl('../img/a.png', BASE)).toBe('https://example.com/blog/img/a.png');
    expect(resolveUrl('/static/a.png', BASE)).toBe('https://example.com/static/a.png');
    expect(resolveUrl('//cdn.example.net/a.png', BASE)).toBe('https://cdn.example.net/a.png');
    expect(resolveUrl('http://other.test/a.png', BASE)).toBe('http://other.test/a.png');
  });

  it('trims whitespace and encodes spaces in paths', () => {
    expect(resolveUrl('  images/a b.png  ', BASE)).toBe('https://example.com/blog/post/images/a%20b.png');
  });

  it('rejects empty values, fragments and non-http schemes', () => {
    for (const bad of [null, undefined, '', '   ', '#top', 'data:image/png;base64,AAAA', 'blob:https://x/y', 'javascript:alert(1)', 'mailto:a@b.c', 'about:blank', 'ftp://x/y.png']) {
      expect(resolveUrl(bad, BASE), String(bad)).toBeNull();
    }
  });

  it('rejects relative URLs when no base is given', () => {
    expect(resolveUrl('images/a.png')).toBeNull();
    expect(resolveUrl('images/a.png', '')).toBeNull();
    expect(resolveUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
  });

  it('lowercases the host and keeps the path case', () => {
    expect(resolveUrl('https://EXAMPLE.com/Images/A.PNG', BASE)).toBe('https://example.com/Images/A.PNG');
  });
});

describe('isHttpUrl / stripHash / hostOf', () => {
  it('checks http(s) URLs', () => {
    expect(isHttpUrl('https://example.com/a')).toBe(true);
    expect(isHttpUrl('http://example.com')).toBe(true);
    expect(isHttpUrl('file:///a.png')).toBe(false);
    expect(isHttpUrl('not a url')).toBe(false);
  });

  it('strips only the fragment', () => {
    expect(stripHash('https://example.com/a.png?x=1#frag')).toBe('https://example.com/a.png?x=1');
  });

  it('reads the host name', () => {
    expect(hostOf('https://www.example.com:8443/a')).toBe('www.example.com');
    expect(hostOf('nonsense')).toBe('');
  });
});
