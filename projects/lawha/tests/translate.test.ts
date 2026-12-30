import { describe, expect, it, vi } from 'vitest';
import {
  buildTranslateUrl,
  decodeHtmlEntities,
  parseMyMemory,
  splitForTranslation,
  translateToEnglish,
  TranslateError,
  TRANSLATE_MESSAGES,
} from '../src/lib/translate';

const bytes = (text: string): number => new TextEncoder().encode(text).length;

describe('translation helpers', () => {
  it('decodes the HTML entities MyMemory returns', () => {
    expect(decodeHtmlEntities('A cat\'s toy & "friend"')).toBe('A cat\'s toy & "friend"');
    expect(decodeHtmlEntities('&#x41;&#66;')).toBe('AB');
    expect(decodeHtmlEntities('no entities here')).toBe('no entities here');
  });

  it('builds an encoded MyMemory URL', () => {
    const text = 'قطة جميلة في الحديقة';
    const url = new URL(buildTranslateUrl(text));
    expect(url.origin + url.pathname).toBe('https://api.mymemory.translated.net/get');
    expect(url.searchParams.get('q')).toBe(text);
    expect(url.searchParams.get('langpair')).toBe('ar|en');
    expect(url.toString()).not.toContain('قطة');
  });

  it('keeps short text in one piece', () => {
    expect(splitForTranslation('  قطة صغيرة  ')).toEqual(['قطة صغيرة']);
    expect(splitForTranslation('   ')).toEqual([]);
  });

  it('splits long text into chunks under the byte limit without losing words', () => {
    const sentence = 'قطة جميلة تجلس على سجادة شرقية في غرفة دافئة. ';
    const text = sentence.repeat(30).trim();
    expect(bytes(text)).toBeGreaterThan(1500);

    const chunks = splitForTranslation(text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(bytes(chunk)).toBeLessThanOrEqual(450);
      expect(chunk.length).toBeGreaterThan(0);
    }
    // Every word is still there, in the same order.
    expect(chunks.join(' ').split(/\s+/)).toEqual(text.replace(/\s+/g, ' ').split(/\s+/));
  });

  it('splits a long sentence on spaces, not inside words', () => {
    const text = 'a'.repeat(250) + ' ' + 'b'.repeat(250) + ' ' + 'c'.repeat(250);
    const chunks = splitForTranslation(text);
    expect(chunks).toEqual(['a'.repeat(250), 'b'.repeat(250), 'c'.repeat(250)]);
  });

  it('handles a single word longer than the limit without looping', () => {
    const longWord = 'x'.repeat(600);
    expect(splitForTranslation(longWord)).toEqual([longWord]);
  });
});

describe('parseMyMemory', () => {
  it('reads a successful translation', () => {
    const result = parseMyMemory({
      responseData: { translatedText: 'A red fox in the snow' },
      quotaFinished: false,
      responseDetails: '',
      responseStatus: 200,
    });
    expect(result).toEqual({ ok: true, text: 'A red fox in the snow' });
  });

  it('accepts a numeric status written as text', () => {
    const result = parseMyMemory({
      responseData: { translatedText: 'A cat&#39;s toy' },
      responseStatus: '200',
    });
    expect(result).toEqual({ ok: true, text: "A cat's toy" });
  });

  it('detects the daily limit in all its forms', () => {
    expect(parseMyMemory({ quotaFinished: true, responseStatus: 200, responseData: { translatedText: '' } })).toEqual({
      ok: false,
      kind: 'quota',
    });
    expect(
      parseMyMemory({
        responseStatus: 429,
        responseDetails: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.',
      }),
    ).toEqual({ ok: false, kind: 'quota' });
    expect(
      parseMyMemory({
        responseStatus: '403',
        responseDetails: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY',
        responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' },
      }),
    ).toEqual({ ok: false, kind: 'quota' });
  });

  it('returns a plain error for other failures', () => {
    expect(parseMyMemory({ responseStatus: 403, responseDetails: 'INVALID LANGUAGE PAIR' })).toEqual({
      ok: false,
      kind: 'error',
    });
    expect(parseMyMemory({ responseStatus: 200, responseData: { translatedText: '   ' } })).toEqual({
      ok: false,
      kind: 'error',
    });
    expect(parseMyMemory(null)).toEqual({ ok: false, kind: 'error' });
    expect(parseMyMemory('oops')).toEqual({ ok: false, kind: 'error' });
  });

  it('has an Arabic message for every translation error kind', () => {
    for (const message of Object.values(TRANSLATE_MESSAGES)) {
      expect(message.length).toBeGreaterThan(20);
      expect(/[\u0600-\u06FF]/.test(message)).toBe(true);
    }
  });
});

type FetchArgs = [input: string, init?: RequestInit];
type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

function myMemoryResponse(translatedText: string, extra: Record<string, unknown> = {}): Response {
  return new Response(
    JSON.stringify({
      responseData: { translatedText, match: 0.9 },
      quotaFinished: false,
      responseDetails: '',
      responseStatus: 200,
      ...extra,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

describe('translateToEnglish', () => {
  it('returns empty text for empty input and copies English without calling the network', async () => {
    const fetchImpl = vi.fn<FetchImpl>();
    expect(await translateToEnglish('   ', { fetchImpl })).toBe('');
    expect(await translateToEnglish('  a red fox  ', { fetchImpl })).toBe('a red fox');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('translates Arabic and decodes entities', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => myMemoryResponse('A cat&#39;s toy'));
    const result = await translateToEnglish('لعبة القطة', { fetchImpl });
    expect(result).toBe("A cat's toy");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url] = fetchImpl.mock.calls[0] as FetchArgs;
    expect(new URL(url).searchParams.get('langpair')).toBe('ar|en');
    expect(new URL(url).searchParams.get('q')).toBe('لعبة القطة');
  });

  it('translates a long prompt in several requests and joins the parts', async () => {
    let call = 0;
    const fetchImpl = vi.fn<FetchImpl>(async () => {
      call += 1;
      return myMemoryResponse(`part${call}`);
    });
    const text = 'قطة جميلة تجلس على السجادة. '.repeat(30).trim();
    const result = await translateToEnglish(text, { fetchImpl });
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(1);
    expect(result).toBe(
      Array.from({ length: fetchImpl.mock.calls.length }, (_, index) => `part${index + 1}`).join(' '),
    );
  });

  it('throws a quota error when the daily limit is reached', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () =>
      new Response(JSON.stringify({ quotaFinished: true, responseStatus: 200, responseData: { translatedText: '' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(translateToEnglish('قطة', { fetchImpl })).rejects.toMatchObject({ name: 'TranslateError', kind: 'quota' });
  });

  it('throws a quota error on HTTP 429', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => new Response('slow down', { status: 429 }));
    await expect(translateToEnglish('قطة', { fetchImpl })).rejects.toMatchObject({ kind: 'quota' });
  });

  it('throws a network error when fetch fails or the request is aborted', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(translateToEnglish('قطة', { fetchImpl })).rejects.toBeInstanceOf(TranslateError);
    await expect(translateToEnglish('قطة', { fetchImpl })).rejects.toMatchObject({ kind: 'network' });

    const hanging = vi.fn<FetchImpl>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    await expect(translateToEnglish('قطة', { fetchImpl: hanging, timeoutMs: 15 })).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('throws a plain error for server failures and bad JSON', async () => {
    const serverError = vi.fn<FetchImpl>(async () => new Response('oops', { status: 500 }));
    await expect(translateToEnglish('قطة', { fetchImpl: serverError })).rejects.toMatchObject({ kind: 'error' });

    const badJson = vi.fn<FetchImpl>(async () => new Response('<html>', { status: 200 }));
    await expect(translateToEnglish('قطة', { fetchImpl: badJson })).rejects.toMatchObject({ kind: 'error' });
  });
});
