// Pure URL helpers shared by the extension, the fallback page and the tests.

const NON_HTTP_SCHEME = /^(data|blob|javascript|mailto|tel|about|file|filesystem|chrome|chrome-extension|edge|moz-extension|view-source):/i;

/**
 * Resolve a raw attribute value against a base URL.
 * Returns an absolute http(s) URL, or null when the value is empty, relative
 * without a base, or not an http(s) resource.
 */
export function resolveUrl(input, baseUrl) {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw || raw.startsWith('#')) return null;
  if (NON_HTTP_SCHEME.test(raw)) return null;
  try {
    const url = new URL(raw, baseUrl || undefined);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

export function isHttpUrl(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function stripHash(href) {
  try {
    const url = new URL(href);
    url.hash = '';
    return url.href;
  } catch {
    return href;
  }
}

export function hostOf(href) {
  try {
    return new URL(href).hostname;
  } catch {
    return '';
  }
}
