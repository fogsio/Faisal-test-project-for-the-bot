// CSS background-image parsing. Pure string work, no DOM needed.
import { resolveUrl } from './url.js';

const URL_TOKEN = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]*))\s*\)/gi;

function unescapeCss(value) {
  return value.replace(/\\(["'()\\ ])/g, '$1');
}

/** All usable image URLs inside one CSS value (e.g. "url(a.png), url('b.jpg')"). */
export function parseBackgroundImageUrls(value, baseUrl) {
  const out = [];
  if (!value) return out;
  const text = String(value);
  URL_TOKEN.lastIndex = 0;
  let match;
  while ((match = URL_TOKEN.exec(text))) {
    const raw = match[1] ?? match[2] ?? match[3] ?? '';
    const resolved = resolveUrl(unescapeCss(raw), baseUrl);
    if (resolved && !out.includes(resolved)) out.push(resolved);
  }
  return out;
}

// Read the value of a CSS declaration starting right after "property:".
// Stops at ";" outside parentheses/quotes, or at "}" for style blocks.
function readDeclarationValue(text, start) {
  let depth = 0;
  let quote = '';
  let i = start;
  for (; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') { depth += 1; continue; }
    if (ch === ')') { if (depth > 0) depth -= 1; continue; }
    if (depth === 0 && (ch === ';' || ch === '}')) break;
  }
  return text.slice(start, i);
}

const BACKGROUND_DECLARATION = /(?:^|[\s;{])(background(?:-image)?)\s*:/gi;

/**
 * Find URLs in every `background` / `background-image` declaration of inline
 * styles or <style> blocks. Gradients and other non-url() values are ignored.
 */
export function extractBackgroundUrlsFromStyle(styleText, baseUrl) {
  const out = [];
  if (!styleText) return out;
  const text = String(styleText);
  BACKGROUND_DECLARATION.lastIndex = 0;
  let match;
  while ((match = BACKGROUND_DECLARATION.exec(text))) {
    const value = readDeclarationValue(text, match.index + match[0].length);
    for (const url of parseBackgroundImageUrls(value, baseUrl)) {
      if (!out.includes(url)) out.push(url);
    }
  }
  return out;
}
