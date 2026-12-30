import { TRANSLATE_MAX_CHUNK_BYTES, TRANSLATE_TIMEOUT_MS } from './constants';
import { cleanPrompt, hasArabic } from './prompt';

export const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';

export type TranslateErrorKind = 'quota' | 'network' | 'error';

export class TranslateError extends Error {
  readonly kind: TranslateErrorKind;

  constructor(kind: TranslateErrorKind, message: string) {
    super(message);
    this.name = 'TranslateError';
    this.kind = kind;
  }
}

export const TRANSLATE_MESSAGES: Record<TranslateErrorKind, string> = {
  quota: 'خدمة الترجمة المجانية وصلت حدّها اليوم. اكتب الوصف بالإنجليزية في الخانة الثانية، أو أعد المحاولة غداً.',
  network: 'تعذّر الاتصال بخدمة الترجمة. تحقّق من الإنترنت أو اكتب الوصف بالإنجليزية في الخانة الثانية.',
  error: 'لم تنجح الترجمة. جرّب مرة أخرى أو اكتب الوصف بالإنجليزية في الخانة الثانية.',
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function fromCodePointSafe(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

/** MyMemory returns HTML entities such as &#39; in translated text. */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => fromCodePointSafe(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => fromCodePointSafe(Number(dec)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => NAMED_ENTITIES[name] ?? '');
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Splits a long prompt into pieces that fit one MyMemory request
 * (about 450 UTF-8 bytes, under its 500-byte limit). It prefers sentence
 * breaks, then spaces, and never splits inside a word.
 */
export function splitForTranslation(text: string, maxBytes: number = TRANSLATE_MAX_CHUNK_BYTES): string[] {
  const clean = cleanPrompt(text);
  if (!clean) return [];
  if (utf8Bytes(clean) <= maxBytes) return [clean];

  const pieces = clean.split(/(?<=[.!?؟])\s+/u).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  const addWord = (word: string) => {
    const candidate = current ? `${current} ${word}` : word;
    if (current && utf8Bytes(candidate) > maxBytes) {
      flush();
      current = word;
    } else {
      current = candidate;
    }
  };

  for (const piece of pieces) {
    const candidate = current ? `${current} ${piece}` : piece;
    if (utf8Bytes(candidate) <= maxBytes) {
      current = candidate;
    } else if (utf8Bytes(piece) <= maxBytes) {
      flush();
      current = piece;
    } else {
      for (const word of piece.split(/\s+/)) addWord(word);
    }
  }
  flush();
  return chunks;
}

export function buildTranslateUrl(text: string, langpair = 'ar|en'): string {
  const url = new URL(MYMEMORY_URL);
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', langpair);
  return url.toString();
}

export type MyMemoryResult = { ok: true; text: string } | { ok: false; kind: 'quota' | 'error' };

/** Parses one MyMemory response body. */
export function parseMyMemory(payload: unknown): MyMemoryResult {
  if (!payload || typeof payload !== 'object') return { ok: false, kind: 'error' };
  const data = payload as {
    responseStatus?: unknown;
    responseDetails?: unknown;
    quotaFinished?: unknown;
    responseData?: { translatedText?: unknown };
  };
  const status = Number(data.responseStatus);
  const details = typeof data.responseDetails === 'string' ? data.responseDetails : '';
  const rawText = typeof data.responseData?.translatedText === 'string' ? data.responseData.translatedText : '';
  const quotaText = `${details} ${rawText}`;

  if (
    data.quotaFinished === true ||
    status === 429 ||
    /MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS|AVAILABLE FREE TRANSLATIONS FOR TODAY/i.test(quotaText)
  ) {
    return { ok: false, kind: 'quota' };
  }

  const text = decodeHtmlEntities(rawText).trim();
  if (status !== 200 || !text) return { ok: false, kind: 'error' };
  return { ok: true, text };
}

export type TranslateFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface TranslateOptions {
  fetchImpl?: TranslateFetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function translateChunk(chunk: string, options: TranslateOptions): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TRANSLATE_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (options.signal?.aborted) {
    clearTimeout(timer);
    throw new TranslateError('network', 'aborted');
  }
  options.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    let response: Response;
    try {
      response = await fetchImpl(buildTranslateUrl(chunk), { method: 'GET', signal: controller.signal });
    } catch (error) {
      throw new TranslateError('network', error instanceof Error ? error.message : String(error));
    }
    if (response.status === 429) throw new TranslateError('quota', 'HTTP 429');
    if (!response.ok) throw new TranslateError('error', `HTTP ${response.status}`);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new TranslateError('error', 'bad JSON');
    }
    const parsed = parseMyMemory(payload);
    if (!parsed.ok) throw new TranslateError(parsed.kind, parsed.kind === 'quota' ? 'daily limit' : 'bad response');
    return parsed.text;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Translates Arabic text to English with MyMemory (free, no key).
 * English text is returned unchanged. Long text is split and joined again.
 */
export async function translateToEnglish(text: string, options: TranslateOptions = {}): Promise<string> {
  const clean = cleanPrompt(text);
  if (!clean) return '';
  if (!hasArabic(clean)) return clean;
  const chunks = splitForTranslation(clean);
  const parts: string[] = [];
  for (const chunk of chunks) parts.push(await translateChunk(chunk, options));
  return cleanPrompt(parts.join(' '));
}
