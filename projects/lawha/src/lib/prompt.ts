/** Removes extra spaces and newlines from a prompt. */
export function cleanPrompt(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when the text has at least one Arabic character. */
export function hasArabic(text: string): boolean {
  return ARABIC_RE.test(text);
}

/**
 * Appends a helper chip to the English prompt: "a cat" + "cinematic photo"
 * becomes "a cat, cinematic photo". Does nothing when the chip is already there.
 */
export function appendChip(prompt: string, chip: string): string {
  const base = cleanPrompt(prompt);
  const addition = cleanPrompt(chip);
  if (!addition) return base;
  if (!base) return addition;
  const lowerBase = base.toLowerCase();
  if (lowerBase.includes(addition.toLowerCase())) return base;
  const trimmed = base.replace(/[.!?؟]+$/, '').replace(/[,;:\s]+$/, '');
  return `${trimmed}, ${addition}`;
}

/** Joins several chips in order. */
export function appendChips(prompt: string, chips: string[]): string {
  return chips.reduce((current, chip) => appendChip(current, chip), prompt);
}

/** Cleans the negative prompt; it is sent only when it is not empty. */
export function cleanNegative(negative: string): string {
  return cleanPrompt(negative).replace(/^[,;]+|[,;]+$/g, '').trim();
}

/**
 * Decides whether the English prompt box must be cleared when the Arabic
 * text changes. It is cleared only while it still holds the automatic
 * translation of the old Arabic text (the user has not edited it or added chips).
 */
export function shouldResetEnglish(options: {
  english: string;
  translatedFrom: string | null;
  englishTouched: boolean;
}): boolean {
  return !options.englishTouched && options.translatedFrom !== null && options.english.length > 0;
}

/** The prompt that will actually be sent, after trimming. */
export function sentPrompt(englishBox: string): string {
  return cleanPrompt(englishBox);
}
