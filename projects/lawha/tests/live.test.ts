// LIVE NETWORK TESTS.
// These tests call the real free services (Pollinations, Hugging Face, MyMemory).
// They are skipped in a normal `npm test` run. Run them with:
//   npm run test:live        (LIVE_TESTS=1 vitest run tests/live.test.ts)
import { describe, expect, it } from 'vitest';
import {
  attemptHfSpace,
  buildPollinationsUrl,
  httpErrorFromResponse,
  type FetchLike,
} from '../src/lib/providers';
import { translateToEnglish, TranslateError } from '../src/lib/translate';
import type { GenerationRequest } from '../src/lib/types';

const LIVE = process.env.LIVE_TESTS === '1';
const liveFetch: FetchLike = (input, init) => fetch(input, init);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!LIVE)('live network (set LIVE_TESTS=1 to run)', () => {
  it(
    'the current Pollinations URL format returns a real image (waits for the shared network rate limit and retries)',
    async () => {
      const request: GenerationRequest = {
        prompt: 'a red fox sitting in fresh snow, soft morning light, detailed photo',
        negativePrompt: '',
        width: 512,
        height: 512,
        seed: 1234,
        engine: 'auto',
      };
      const url = buildPollinationsUrl(request);
      let response: Response | null = null;
      // The free tier allows one image per 45 s per network, and CI/cloud
      // networks are shared. Wait for the window (up to 50 s) and retry a few times.
      const maxAttempts = 5;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        response = await fetch(url, { signal: AbortSignal.timeout(100_000) });
        if (response.ok) break;
        const body = await response.text();
        const error = httpErrorFromResponse('pollinations', response.status, response.headers, body);
        console.log(`[live] Pollinations attempt ${attempt + 1}: HTTP ${response.status} (${error.kind}, retry after ${error.retryAfterSec ?? '?'}s)`);
        if (error.kind !== 'rate-limit' || attempt === maxAttempts - 1) {
          throw new Error(`Pollinations answered HTTP ${response.status}: ${body.slice(0, 200)}`);
        }
        const waitSec = Math.min(error.retryAfterSec ?? 45, 50);
        await sleep(waitSec * 1000 + 2000);
      }

      expect(response).not.toBeNull();
      expect(response?.status).toBe(200);
      expect(response?.headers.get('content-type') ?? '').toMatch(/^image\//);
      const bytes = new Uint8Array(await (response as Response).arrayBuffer());
      console.log(`[live] Pollinations returned ${bytes.byteLength} bytes of ${response?.headers.get('content-type')}`);
      expect(bytes.byteLength).toBeGreaterThan(1000);
    },
    360_000,
  );

  it(
    'the free Hugging Face Space flow returns a real image',
    async () => {
      const request: GenerationRequest = {
        prompt: 'a blue robot watering a small garden, digital painting',
        negativePrompt: '',
        width: 512,
        height: 512,
        seed: 77,
        engine: 'huggingface',
      };
      const image = await attemptHfSpace(request, { fetchImpl: liveFetch, timeoutMs: 100_000 });
      console.log(`[live] Hugging Face returned ${image.blob.size} bytes of ${image.mime}`);
      expect(image.providerId).toBe('huggingface-space');
      expect(image.mime).toMatch(/^image\//);
      expect(image.blob.size).toBeGreaterThan(1000);
    },
    150_000,
  );

  it(
    'MyMemory translates an Arabic prompt to English',
    async () => {
      try {
        const english = await translateToEnglish('قطة جميلة تجلس في الحديقة');
        console.log(`[live] MyMemory translation: ${english}`);
        expect(english.toLowerCase()).toContain('cat');
      } catch (error) {
        if (error instanceof TranslateError && error.kind === 'quota') {
          console.warn('[live] MyMemory daily limit reached on this network; translation was not verified.');
          return;
        }
        throw error;
      }
    },
    60_000,
  );
});
