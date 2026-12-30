import { ATTEMPT_TIMEOUT_MS, MAX_RATE_WAIT_MS, PROVIDER_LABELS, SEED_MAX } from './constants';
import {
  AllProvidersFailedError,
  CancelledError,
  ProviderError,
  type Engine,
  type GeneratedImage,
  type GenerationEvent,
  type GenerationRequest,
  type ProviderFailure,
  type ProviderFailureKind,
  type ProviderId,
  type ProviderKeys,
} from './types';

// ---------------------------------------------------------------------------
// Provider endpoints. Everything that depends on a provider lives in this
// module, so a dead service is swapped in one place.
// ---------------------------------------------------------------------------

/** Pollinations "classic" image API: free, no key, about 1 image / 45 s per network. */
export const POLLINATIONS_BASE = 'https://image.pollinations.ai/prompt/';
export const POLLINATIONS_MODELS_URL = 'https://image.pollinations.ai/models';
/** Pollinations API for users who bring their own key (Authorization: Bearer). */
export const POLLINATIONS_GEN_BASE = 'https://gen.pollinations.ai/image/';
/** Free public Hugging Face Space running FLUX.1-schnell (fallback, no key). */
export const HF_SPACE_BASE = 'https://black-forest-labs-flux-1-schnell.hf.space';
export const HF_SPACE_PATH = '/gradio_api/call/infer';
export const HF_SPACE_ENDPOINT = `${HF_SPACE_BASE}${HF_SPACE_PATH}`;
/** Hugging Face Inference Providers router, used only with the user's own token. */
export const HF_ROUTER_URL = 'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell';

export const HF_SPACE_STEPS = 4;
export const HF_STEPS_MIN = 1;
export const HF_STEPS_MAX = 50;
export const HF_SIDE_MIN = 256;
export const HF_SIDE_MAX = 2048;
export const POLLINATIONS_FREE_LIMIT_SEC = 45;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init);

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

/** Free providers only: the primary is Pollinations and Hugging Face is the fallback. */
export function freeProviderOrder(engine: Engine): ProviderId[] {
  return engine === 'huggingface' ? ['huggingface-space', 'pollinations'] : ['pollinations', 'huggingface-space'];
}

/**
 * Full fallback order. Providers that use the user's own key come first
 * (only when a key is saved); then the free providers.
 */
export function providerOrder(engine: Engine, keys: ProviderKeys): ProviderId[] {
  const order: ProviderId[] = [];
  if (keys.huggingface.trim()) order.push('huggingface-key');
  if (keys.pollinations.trim()) order.push('pollinations-key');
  order.push(...freeProviderOrder(engine));
  return order;
}

// ---------------------------------------------------------------------------
// URL / request builders (pure, unit tested)
// ---------------------------------------------------------------------------

/** Model parameter for the free Pollinations endpoint. null = let the service choose. */
export function pollinationsFreeModel(engine: Engine): string | null {
  if (engine === 'sana') return 'sana';
  if (engine === 'turbo') return 'turbo';
  return null;
}

/** Model parameter for the keyed Pollinations endpoint (gen.pollinations.ai). */
export function pollinationsKeyedModel(engine: Engine): string {
  return engine === 'sana' ? 'z-image-turbo' : 'flux';
}

/** Builds the free Pollinations image URL. */
export function buildPollinationsUrl(request: GenerationRequest): string {
  const url = new URL(`${POLLINATIONS_BASE}${encodeURIComponent(request.prompt)}`);
  url.searchParams.set('width', String(request.width));
  url.searchParams.set('height', String(request.height));
  url.searchParams.set('seed', String(request.seed));
  const model = pollinationsFreeModel(request.engine);
  if (model) url.searchParams.set('model', model);
  url.searchParams.set('nologo', 'true');
  url.searchParams.set('private', 'true');
  const negative = request.negativePrompt.trim();
  if (negative) url.searchParams.set('negative_prompt', negative);
  return url.toString();
}

/** Builds the keyed Pollinations URL. The key itself goes in the Authorization header. */
export function buildPollinationsKeyUrl(request: GenerationRequest): string {
  const url = new URL(`${POLLINATIONS_GEN_BASE}${encodeURIComponent(request.prompt)}`);
  url.searchParams.set('width', String(request.width));
  url.searchParams.set('height', String(request.height));
  url.searchParams.set('seed', String(request.seed));
  url.searchParams.set('model', pollinationsKeyedModel(request.engine));
  return url.toString();
}

/** FLUX.1-schnell accepts 256..2048 and works best with sides divisible by 8. */
export function clampHfDimension(value: number): number {
  if (!Number.isFinite(value)) return HF_SIDE_MIN;
  const rounded = Math.round(value / 8) * 8;
  return Math.min(HF_SIDE_MAX, Math.max(HF_SIDE_MIN, rounded));
}

export interface HttpRequestSpec {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
}

/** Request for the free Hugging Face Space (Gradio call API). */
export function buildHfSpaceRequest(request: GenerationRequest): HttpRequestSpec {
  return {
    url: HF_SPACE_ENDPOINT,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // Order follows the Space signature: prompt, seed, randomize_seed, width, height, steps.
      data: [
        request.prompt,
        request.seed,
        false,
        clampHfDimension(request.width),
        clampHfDimension(request.height),
        HF_SPACE_STEPS,
      ],
    }),
  };
}

/** Request for Hugging Face Inference Providers with the user's own token. */
export function buildHfKeyRequest(request: GenerationRequest, token: string): HttpRequestSpec {
  return {
    url: HF_ROUTER_URL,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.trim()}` },
    body: JSON.stringify({
      inputs: request.prompt,
      parameters: {
        width: clampHfDimension(request.width),
        height: clampHfDimension(request.height),
        seed: request.seed,
        num_inference_steps: HF_SPACE_STEPS,
      },
    }),
  };
}

// ---------------------------------------------------------------------------
// Response parsing
// ---------------------------------------------------------------------------

export interface SseEvent {
  event: string;
  data: string;
}

/** Minimal Server-Sent Events parser (event + data lines, blank-line separated). */
export function parseSseEvents(text: string): SseEvent[] {
  const events: SseEvent[] = [];
  const blocks = text.replace(/\r\n/g, '\n').split(/\n\n+/);
  for (const block of blocks) {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const index = line.indexOf(':');
      const field = index === -1 ? line : line.slice(0, index);
      let value = index === -1 ? '' : line.slice(index + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') event = value;
      else if (field === 'data') dataLines.push(value);
    }
    if (dataLines.length > 0) events.push({ event, data: dataLines.join('\n') });
  }
  return events;
}

export interface HfSpaceResult {
  imageUrl: string;
  seed: number | null;
}

function kindFromHfErrorText(text: string): ProviderFailureKind {
  const lower = text.toLowerCase();
  if (lower.includes('too many requests') || lower.includes('rate limit')) return 'rate-limit';
  if (lower.includes('quota') || lower.includes('exceeded')) return 'quota';
  if (lower.includes('token') || lower.includes('unauthorized') || lower.includes('private')) return 'auth';
  return 'server';
}

/**
 * Reads the Gradio SSE stream of the FLUX.1-schnell Space and pulls out the
 * image URL. Heartbeat events are ignored; an error event becomes a ProviderError.
 */
export function parseHfSpaceSse(text: string): HfSpaceResult {
  const events = parseSseEvents(text);
  let errorData: string | null = null;

  for (const item of events) {
    if (item.event === 'error') {
      errorData = item.data;
      continue;
    }
    if (item.event !== 'complete') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.data);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) continue;
    const first: unknown = parsed[0];
    const candidate = Array.isArray(first) ? first[0] : first;
    const url =
      candidate && typeof candidate === 'object' && typeof (candidate as { url?: unknown }).url === 'string'
        ? (candidate as { url: string }).url
        : null;
    if (url && /^https?:\/\//i.test(url)) {
      const seedValue = typeof parsed[1] === 'number' && Number.isFinite(parsed[1]) ? Math.trunc(parsed[1]) : null;
      return { imageUrl: url, seed: seedValue !== null && seedValue >= 0 && seedValue <= SEED_MAX ? seedValue : null };
    }
  }

  if (errorData !== null) {
    const trimmed = errorData.replace(/^"|"$/g, '').slice(0, 300);
    throw new ProviderError('huggingface-space', kindFromHfErrorText(trimmed), trimmed || 'Hugging Face error event');
  }
  throw new ProviderError('huggingface-space', 'bad-response', 'SSE stream had no complete image event');
}

export function parseRetryAfterHeader(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? Math.min(seconds, 600) : undefined;
  }
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) {
    const seconds = Math.ceil((date - Date.now()) / 1000);
    return seconds > 0 ? Math.min(seconds, 600) : undefined;
  }
  return undefined;
}

export function parseRetryAfterText(text: string): number | undefined {
  const match = /retry after\s+(\d+)\s*(?:s|sec|secs|seconds?)\b/i.exec(text);
  if (!match) return undefined;
  const seconds = Number(match[1]);
  return seconds > 0 ? Math.min(seconds, 600) : undefined;
}

/**
 * Turns a non-2xx provider response into a typed ProviderError.
 * Pollinations signals overload either as 402 FREE_LIMIT or as 503
 * SERVICE_UNAVAILABLE with "Retry after Ns" and a Retry-After header.
 */
export function httpErrorFromResponse(
  providerId: ProviderId,
  status: number,
  headers: Headers | null | undefined,
  bodyText: string,
): ProviderError {
  const snippet = bodyText.replace(/\s+/g, ' ').trim().slice(0, 240);
  const lower = bodyText.toLowerCase();
  const retryAfterSec = parseRetryAfterHeader(headers?.get?.('retry-after')) ?? parseRetryAfterText(bodyText);

  if (lower.includes('quota') && (lower.includes('exceed') || lower.includes('exhaust') || lower.includes('limit'))) {
    return new ProviderError(providerId, 'quota', snippet || `HTTP ${status}`);
  }
  const overloaded =
    status === 402 ||
    status === 429 ||
    (status === 503 &&
      (retryAfterSec !== undefined ||
        lower.includes('retry after') ||
        lower.includes('free_limit') ||
        lower.includes('at its limit')));
  if (overloaded) {
    const fallback = providerId.startsWith('pollinations') ? POLLINATIONS_FREE_LIMIT_SEC : 60;
    return new ProviderError(providerId, 'rate-limit', snippet || `HTTP ${status}`, retryAfterSec ?? fallback);
  }
  if (status === 401 || status === 403) return new ProviderError(providerId, 'auth', snippet || `HTTP ${status}`);
  if (status >= 500) return new ProviderError(providerId, 'server', snippet || `HTTP ${status}`);
  return new ProviderError(providerId, 'bad-response', snippet || `HTTP ${status}`);
}

// ---------------------------------------------------------------------------
// Running one provider attempt (with a timeout and cancel support)
// ---------------------------------------------------------------------------

export interface AttemptContext {
  fetchImpl: FetchLike;
  signal?: AbortSignal;
  timeoutMs: number;
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function isImageContentType(contentType: string): boolean {
  return contentType.startsWith('image/');
}

async function withAttemptSignal<T>(providerId: ProviderId, ctx: AttemptContext, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (ctx.signal?.aborted) throw new CancelledError();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1, ctx.timeoutMs));
  const onAbort = () => controller.abort();
  ctx.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    return await fn(controller.signal);
  } catch (error) {
    if (error instanceof ProviderError || error instanceof CancelledError) throw error;
    if (ctx.signal?.aborted) throw new CancelledError();
    if (timedOut) throw new ProviderError(providerId, 'timeout', `No answer within ${ctx.timeoutMs} ms`);
    throw new ProviderError(providerId, 'network', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener('abort', onAbort);
  }
}

/** Free Pollinations (key === null) or keyed Pollinations (gen.pollinations.ai). */
export async function attemptPollinations(
  request: GenerationRequest,
  key: string | null,
  ctx: AttemptContext,
): Promise<GeneratedImage> {
  const providerId: ProviderId = key ? 'pollinations-key' : 'pollinations';
  const url = key ? buildPollinationsKeyUrl(request) : buildPollinationsUrl(request);
  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;

  return withAttemptSignal(providerId, ctx, async (signal) => {
    const response = await ctx.fetchImpl(url, { method: 'GET', headers, signal });
    if (!response.ok) throw httpErrorFromResponse(providerId, response.status, response.headers, await safeText(response));
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (!isImageContentType(contentType)) {
      throw new ProviderError(providerId, 'bad-response', `Expected an image, got "${contentType || 'unknown'}"`);
    }
    const blob = await response.blob();
    if (blob.size < 64) throw new ProviderError(providerId, 'bad-response', 'Image response was empty');
    return { blob, mime: blob.type || contentType, providerId, seed: request.seed };
  });
}

/** Free Hugging Face Space (FLUX.1-schnell): submit, read the SSE stream, fetch the image. */
export async function attemptHfSpace(request: GenerationRequest, ctx: AttemptContext): Promise<GeneratedImage> {
  const providerId: ProviderId = 'huggingface-space';
  const spec = buildHfSpaceRequest(request);

  return withAttemptSignal(providerId, ctx, async (signal) => {
    const submit = await ctx.fetchImpl(spec.url, { method: spec.method, headers: spec.headers, body: spec.body, signal });
    if (!submit.ok) throw httpErrorFromResponse(providerId, submit.status, submit.headers, await safeText(submit));

    let submitted: unknown;
    try {
      submitted = await submit.json();
    } catch {
      throw new ProviderError(providerId, 'bad-response', 'Invalid JSON from Hugging Face');
    }
    const eventId =
      submitted && typeof submitted === 'object' && typeof (submitted as { event_id?: unknown }).event_id === 'string'
        ? (submitted as { event_id: string }).event_id
        : '';
    if (!eventId) throw new ProviderError(providerId, 'bad-response', 'Hugging Face did not return an event id');

    const stream = await ctx.fetchImpl(`${HF_SPACE_ENDPOINT}/${encodeURIComponent(eventId)}`, {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal,
    });
    if (!stream.ok) throw httpErrorFromResponse(providerId, stream.status, stream.headers, await safeText(stream));
    const { imageUrl, seed } = parseHfSpaceSse(await stream.text());

    const imageResponse = await ctx.fetchImpl(imageUrl, { method: 'GET', signal });
    if (!imageResponse.ok) {
      throw httpErrorFromResponse(providerId, imageResponse.status, imageResponse.headers, await safeText(imageResponse));
    }
    const contentType = (imageResponse.headers.get('content-type') ?? '').toLowerCase();
    if (!isImageContentType(contentType)) {
      throw new ProviderError(providerId, 'bad-response', `Expected an image, got "${contentType || 'unknown'}"`);
    }
    const blob = await imageResponse.blob();
    if (blob.size < 64) throw new ProviderError(providerId, 'bad-response', 'Image response was empty');
    return { blob, mime: blob.type || contentType, providerId, seed: seed ?? request.seed };
  });
}

/** Hugging Face Inference Providers with the user's own token. */
export async function attemptHfKey(request: GenerationRequest, token: string, ctx: AttemptContext): Promise<GeneratedImage> {
  const providerId: ProviderId = 'huggingface-key';
  const spec = buildHfKeyRequest(request, token);

  return withAttemptSignal(providerId, ctx, async (signal) => {
    const response = await ctx.fetchImpl(spec.url, { method: spec.method, headers: spec.headers, body: spec.body, signal });
    if (!response.ok) throw httpErrorFromResponse(providerId, response.status, response.headers, await safeText(response));
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (!isImageContentType(contentType)) {
      throw new ProviderError(providerId, 'bad-response', `Expected an image, got "${contentType || 'unknown'}"`);
    }
    const blob = await response.blob();
    if (blob.size < 64) throw new ProviderError(providerId, 'bad-response', 'Image response was empty');
    return { blob, mime: blob.type || contentType, providerId, seed: request.seed };
  });
}

export async function attemptProvider(
  providerId: ProviderId,
  request: GenerationRequest,
  keys: ProviderKeys,
  ctx: AttemptContext,
): Promise<GeneratedImage> {
  switch (providerId) {
    case 'pollinations':
      return attemptPollinations(request, null, ctx);
    case 'pollinations-key':
      return attemptPollinations(request, keys.pollinations, ctx);
    case 'huggingface-space':
      return attemptHfSpace(request, ctx);
    case 'huggingface-key':
      return attemptHfKey(request, keys.huggingface, ctx);
  }
}

// ---------------------------------------------------------------------------
// Rate-limit memory and the full fallback loop
// ---------------------------------------------------------------------------

/** Remembers which provider is rate-limited until when. One instance per app. */
export class RateLimitTracker {
  private readonly until = new Map<ProviderId, number>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  remainingMs(providerId: ProviderId): number {
    const end = this.until.get(providerId);
    if (end === undefined) return 0;
    const remaining = end - this.now();
    if (remaining <= 0) {
      this.until.delete(providerId);
      return 0;
    }
    return remaining;
  }

  markLimited(providerId: ProviderId, seconds: number): void {
    this.until.set(providerId, this.now() + Math.max(1, seconds) * 1000);
  }

  clear(providerId: ProviderId): void {
    this.until.delete(providerId);
  }
}

export type SleepLike = (ms: number, signal?: AbortSignal) => Promise<void>;

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new CancelledError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function waitWithCountdown(
  providerId: ProviderId,
  totalMs: number,
  options: { signal?: AbortSignal; onEvent?: (event: GenerationEvent) => void; sleep: SleepLike; now: () => number },
): Promise<void> {
  const end = options.now() + totalMs;
  for (;;) {
    if (options.signal?.aborted) throw new CancelledError();
    const remainingMs = end - options.now();
    if (remainingMs <= 0) break;
    options.onEvent?.({ type: 'waiting', providerId, seconds: Math.ceil(remainingMs / 1000) });
    await options.sleep(Math.min(1000, remainingMs), options.signal);
  }
  if (options.signal?.aborted) throw new CancelledError();
}

export interface GenerateOptions {
  keys?: Partial<ProviderKeys>;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  tracker?: RateLimitTracker;
  timeoutMs?: number;
  maxRateWaitMs?: number;
  onEvent?: (event: GenerationEvent) => void;
  sleep?: SleepLike;
  now?: () => number;
}

/**
 * Generates one image. Providers are tried in fallback order. A provider that
 * is known to be rate-limited is skipped until its window resets. When every
 * provider failed and one was only rate-limited for a short while, the call
 * waits (with a visible countdown) and retries that provider once.
 */
export async function generateImage(request: GenerationRequest, options: GenerateOptions = {}): Promise<GeneratedImage> {
  const keys: ProviderKeys = {
    pollinations: options.keys?.pollinations?.trim() ?? '',
    huggingface: options.keys?.huggingface?.trim() ?? '',
  };
  const now = options.now ?? (() => Date.now());
  const tracker = options.tracker ?? new RateLimitTracker(now);
  const sleep = options.sleep ?? defaultSleep;
  const ctx: AttemptContext = {
    fetchImpl: options.fetchImpl ?? defaultFetch,
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? ATTEMPT_TIMEOUT_MS,
  };
  const maxRateWaitMs = options.maxRateWaitMs ?? MAX_RATE_WAIT_MS;
  const failures: ProviderFailure[] = [];
  const limited: { providerId: ProviderId; retryAtMs: number }[] = [];

  const tryProvider = async (providerId: ProviderId): Promise<GeneratedImage | null> => {
    options.onEvent?.({ type: 'provider-start', providerId });
    try {
      return await attemptProvider(providerId, request, keys, ctx);
    } catch (error) {
      if (error instanceof CancelledError || options.signal?.aborted) throw new CancelledError();
      const failure =
        error instanceof ProviderError
          ? error
          : new ProviderError(providerId, 'network', error instanceof Error ? error.message : String(error));
      options.onEvent?.({ type: 'provider-failed', providerId, kind: failure.kind });
      failures.push({ providerId, kind: failure.kind, message: failure.message });
      if (failure.kind === 'rate-limit') {
        const seconds = failure.retryAfterSec ?? POLLINATIONS_FREE_LIMIT_SEC;
        tracker.markLimited(providerId, seconds);
        limited.push({ providerId, retryAtMs: now() + seconds * 1000 });
      }
      return null;
    }
  };

  for (const providerId of providerOrder(request.engine, keys)) {
    if (tracker.remainingMs(providerId) > 0) {
      failures.push({ providerId, kind: 'rate-limit', message: 'Skipped: still inside the rate-limit window' });
      continue;
    }
    const image = await tryProvider(providerId);
    if (image) return image;
  }

  // Every provider failed. If one was only rate-limited, wait for its window
  // (when it is short) and give it one more chance.
  const candidates = limited
    .map((item) => ({ providerId: item.providerId, waitMs: item.retryAtMs - now() }))
    .filter((item) => item.waitMs <= maxRateWaitMs)
    .sort((a, b) => a.waitMs - b.waitMs);
  if (candidates.length > 0) {
    const next = candidates[0];
    if (next.waitMs > 0) {
      await waitWithCountdown(next.providerId, next.waitMs, {
        signal: options.signal,
        onEvent: options.onEvent,
        sleep,
        now,
      });
    }
    tracker.clear(next.providerId);
    const image = await tryProvider(next.providerId);
    if (image) return image;
  }

  throw new AllProvidersFailedError(failures);
}

/** Small helper for the UI: which provider is being tried right now. */
export function providerLabel(providerId: ProviderId): string {
  return PROVIDER_LABELS[providerId] ?? providerId;
}
