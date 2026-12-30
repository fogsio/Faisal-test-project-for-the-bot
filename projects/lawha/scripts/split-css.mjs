// Minify src/styles.css and split it into two small static stylesheets that
// index.html links directly (public/theme-1.css, public/theme-2.css).
// Vite copies public/ to the project root, so the published site loads both.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src', 'styles.css'), 'utf8');

function minifyCss(css) {
  let out = '';
  let quote = null;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += css[i + 1] ?? '';
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    out += ch;
  }
  return out
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};:,>~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

// Split at a top-level rule boundary closest to the middle of the file.
function splitAtTopLevel(css) {
  let depth = 0;
  let quote = null;
  const candidates = [];
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) candidates.push(i + 1);
    }
  }
  const target = css.length / 2;
  let cut = candidates[0] ?? css.length;
  for (const point of candidates) {
    if (Math.abs(point - target) < Math.abs(cut - target)) cut = point;
  }
  return [css.slice(0, cut), css.slice(cut)];
}

const minified = minifyCss(source);
const [first, second] = splitAtTopLevel(minified);
const outDir = join(root, 'public');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'theme-1.css'), first, 'utf8');
writeFileSync(join(outDir, 'theme-2.css'), second, 'utf8');
console.log(`theme-1.css ${first.length} B, theme-2.css ${second.length} B`);
