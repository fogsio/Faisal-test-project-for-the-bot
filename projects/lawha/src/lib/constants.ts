import type { Engine, ProviderId } from './types';

export const SEED_MAX = 2_147_483_647;
export const MAX_IMAGES = 4;

/** Largest custom side we accept. Hugging Face accepts up to 2048. */
export const SIZE_MIN = 256;
export const SIZE_MAX = 2048;

/** One provider attempt (request + image bytes) may take this long. */
export const ATTEMPT_TIMEOUT_MS = 90_000;
/** After every provider failed, wait at most this long for a rate-limited one. */
export const MAX_RATE_WAIT_MS = 50_000;
/** Translation request timeout (per chunk). */
export const TRANSLATE_TIMEOUT_MS = 25_000;
export const TRANSLATE_MAX_CHUNK_BYTES = 450;

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  pollinations: 'Pollinations',
  'huggingface-space': 'Hugging Face',
  'pollinations-key': 'Pollinations (مفتاحك)',
  'huggingface-key': 'Hugging Face (مفتاحك)',
};

export interface EngineOption {
  id: Engine;
  label: string;
  hint: string;
}

export const ENGINES: EngineOption[] = [
  { id: 'auto', label: 'تلقائي (موصى به)', hint: 'Pollinations أولاً، ثم Hugging Face عند الازدحام' },
  { id: 'huggingface', label: 'FLUX.1 schnell', hint: 'Hugging Face أولاً، ثم Pollinations' },
  { id: 'sana', label: 'Sana (Pollinations)', hint: 'نموذج Sana عبر Pollinations' },
  { id: 'turbo', label: 'Turbo (Pollinations)', hint: 'نموذج Turbo عبر Pollinations' },
];

export interface SizePreset {
  id: 'square' | 'portrait' | 'landscape' | 'phone';
  label: string;
  width: number;
  height: number;
}

export const SIZE_PRESETS: SizePreset[] = [
  { id: 'square', label: 'مربع', width: 1024, height: 1024 },
  { id: 'portrait', label: 'طولي', width: 768, height: 1024 },
  { id: 'landscape', label: 'عرضي', width: 1024, height: 768 },
  { id: 'phone', label: 'خلفية هاتف', width: 1080, height: 1920 },
];

export interface ChipGroup {
  id: 'style' | 'lighting' | 'mood' | 'camera';
  label: string;
  chips: string[];
}

/** English helper chips appended to the prompt that is sent to the provider. */
export const CHIP_GROUPS: ChipGroup[] = [
  {
    id: 'style',
    label: 'الأسلوب',
    chips: [
      'cinematic photo, realistic',
      'digital painting, concept art',
      'watercolor illustration',
      '3D render, Pixar style',
      'anime style, Studio Ghibli',
      'minimalist flat vector illustration',
    ],
  },
  {
    id: 'lighting',
    label: 'الإضاءة',
    chips: [
      'golden hour lighting',
      'soft studio lighting',
      'neon cyberpunk lights',
      'dramatic rim light',
      'bright daylight',
    ],
  },
  {
    id: 'mood',
    label: 'المزاج',
    chips: ['calm and peaceful', 'epic and dramatic', 'mysterious and moody', 'warm and cozy', 'joyful and vibrant'],
  },
  {
    id: 'camera',
    label: 'الكاميرا',
    chips: [
      'close-up portrait, 85mm lens, bokeh',
      'wide-angle landscape shot',
      'aerial drone view',
      'low-angle shot',
      'macro photography',
      'isometric view',
    ],
  },
];

/** Arabic prompt examples shown as one-tap chips. */
export const PROMPT_EXAMPLES: { label: string; prompt: string }[] = [
  { label: 'قطة على سجادة', prompt: 'قطة عربية جميلة تجلس على سجادة شرقية في غرفة دافئة بإضاءة ناعمة' },
  { label: 'مدينة عند الغروب', prompt: 'مدينة قديمة على ساحل البحر عند الغروب، قوارب خشبية ومئذنة في الأفق' },
  { label: 'رائد فضاء', prompt: 'رائد فضاء عربي يقرأ كتاباً على سطح القمر تحت سماء مليئة بالنجوم' },
  { label: 'قهوة ومطر', prompt: 'كوب قهوة عربي على طاولة خشبية بجانب نافذة يهطل عليها المطر' },
  { label: 'فارس في الصحراء', prompt: 'فارس على حصان أبيض في صحراء ذهبية تحت سماء صافية عند الغروب' },
  { label: 'قرية جبلية', prompt: 'لوحة زيتية لبيت طيني في قرية جبلية هادئة مع أشجار زيتون' },
];
