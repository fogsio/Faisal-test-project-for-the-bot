// Shared runtime context for the UI modules: DOM helper, app state and the
// mutable handles that both main.ts and gallery.ts need to touch.
import type { SizePreset } from '../lib/constants';
import type { HistoryRecord, HistoryStore } from '../lib/history';
import { RateLimitTracker } from '../lib/providers';
import { randomSeed } from '../lib/seed';
import type { Engine, ProviderKeys } from '../lib/types';

export function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

export type SizeId = SizePreset['id'] | 'custom';

export const KEYS_STORAGE = 'lawha.keys.v1';

export const state = {
  promptAr: '',
  translatedFrom: null as string | null,
  englishTouched: false,
  sizeId: 'square' as SizeId,
  customWidth: 1024,
  customHeight: 1024,
  count: 1,
  engine: 'auto' as Engine,
  seed: randomSeed(),
  seedLocked: false,
  keys: { pollinations: '', huggingface: '' } as ProviderKeys,
};

export type RegenerateFn = (record: HistoryRecord, withNewSeed: boolean) => void;

export const rt = {
  rateTracker: new RateLimitTracker(),
  busy: false,
  translating: false,
  activeController: null as AbortController | null,

  store: null as HistoryStore | null,
  records: [] as HistoryRecord[],
  historyReady: Promise.resolve() as Promise<void>,
  objectUrls: new Map<string, string>(),

  toastTimer: undefined as number | undefined,

  lightboxRecord: null as HistoryRecord | null,
  lightboxReturnFocus: null as HTMLElement | null,
  confirmReturnFocus: null as HTMLElement | null,

  regenerate: null as RegenerateFn | null,
};

// Form + status elements, looked up once the page body is parsed.
export const arBox = el<HTMLTextAreaElement>('prompt-ar');
export const enBox = el<HTMLTextAreaElement>('prompt-en');
export const negInput = el<HTMLInputElement>('negative');
export const seedInput = el<HTMLInputElement>('seed');
export const engineSelect = el<HTMLSelectElement>('engine');
export const translateStatus = el<HTMLParagraphElement>('translate-status');
export const formError = el<HTMLParagraphElement>('form-error');
export const statusPanel = el<HTMLElement>('status-panel');
export const statusMain = el<HTMLParagraphElement>('status-main');
export const statusSub = el<HTMLParagraphElement>('status-sub');
export const cancelBtn = el<HTMLButtonElement>('cancel-btn');
export const errorPanel = el<HTMLElement>('error-panel');

export type Tone = 'none' | 'pending' | 'ok' | 'error' | 'warn';

export function setInlineStatus(node: HTMLElement, text: string, tone: Tone): void {
  node.textContent = text;
  if (tone === 'none' || !text) node.removeAttribute('data-tone');
  else node.dataset.tone = tone;
}

export function setTranslateStatus(text: string, tone: Tone): void {
  setInlineStatus(translateStatus, text, tone);
}

export function clearFormError(): void {
  formError.hidden = true;
  formError.textContent = '';
}

export function showFormError(message: string): void {
  formError.textContent = message;
  formError.hidden = false;
}

export function showToast(message: string, duration = 2600): void {
  const toast = el('toast');
  toast.textContent = message;
  toast.hidden = false;
  if (rt.toastTimer) window.clearTimeout(rt.toastTimer);
  rt.toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, duration);
}
