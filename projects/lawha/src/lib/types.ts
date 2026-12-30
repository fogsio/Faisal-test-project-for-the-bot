export type Engine = 'auto' | 'huggingface' | 'sana' | 'turbo';

export type ProviderId = 'pollinations' | 'huggingface-space' | 'pollinations-key' | 'huggingface-key';

export interface ProviderKeys {
  /** Optional Pollinations API key (sent only to gen.pollinations.ai). */
  pollinations: string;
  /** Optional Hugging Face token (sent only to router.huggingface.co). */
  huggingface: string;
}

export interface GenerationRequest {
  /** The final English prompt that is sent to the provider. */
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  seed: number;
  engine: Engine;
}

export type FailureKind =
  | 'rate-limit'
  | 'quota'
  | 'auth'
  | 'network'
  | 'timeout'
  | 'server'
  | 'bad-response'
  | 'cancelled';

export type ProviderFailureKind = Exclude<FailureKind, 'cancelled'>;

/** A failure from one provider. The message is for logs; the UI uses `kind`. */
export class ProviderError extends Error {
  readonly providerId: ProviderId;
  readonly kind: ProviderFailureKind;
  readonly retryAfterSec: number | undefined;

  constructor(providerId: ProviderId, kind: ProviderFailureKind, message: string, retryAfterSec?: number) {
    super(message);
    this.name = 'ProviderError';
    this.providerId = providerId;
    this.kind = kind;
    this.retryAfterSec = retryAfterSec;
  }
}

/** The user pressed cancel. */
export class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}

export interface ProviderFailure {
  providerId: ProviderId;
  kind: ProviderFailureKind;
  message: string;
}

export class AllProvidersFailedError extends Error {
  readonly failures: ProviderFailure[];

  constructor(failures: ProviderFailure[]) {
    super('all providers failed');
    this.name = 'AllProvidersFailedError';
    this.failures = failures;
  }
}

export interface GeneratedImage {
  blob: Blob;
  mime: string;
  providerId: ProviderId;
  seed: number;
}

export type GenerationEvent =
  | { type: 'provider-start'; providerId: ProviderId }
  | { type: 'provider-failed'; providerId: ProviderId; kind: ProviderFailureKind }
  | { type: 'waiting'; providerId: ProviderId; seconds: number };
