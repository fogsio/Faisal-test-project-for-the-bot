import { describe, expect, it } from 'vitest';
import { appendChip, appendChips, cleanNegative, cleanPrompt, hasArabic, sentPrompt, shouldResetEnglish } from '../src/lib/prompt';

describe('prompt building', () => {
  it('cleans whitespace and newlines', () => {
    expect(cleanPrompt('  a red   fox\nin the\tsnow  ')).toBe('a red fox in the snow');
  });

  it('detects Arabic text', () => {
    expect(hasArabic('قطة جميلة')).toBe(true);
    expect(hasArabic('a cat 123')).toBe(false);
    expect(hasArabic('قطة cat')).toBe(true);
  });

  it('appends a chip to an empty prompt without a comma', () => {
    expect(appendChip('', 'cinematic photo, realistic')).toBe('cinematic photo, realistic');
    expect(appendChip('   ', 'golden hour lighting')).toBe('golden hour lighting');
  });

  it('appends chips in order with a comma', () => {
    expect(appendChip('a red fox in the snow', 'cinematic photo')).toBe('a red fox in the snow, cinematic photo');
    expect(appendChips('a red fox', ['cinematic photo', 'golden hour lighting'])).toBe(
      'a red fox, cinematic photo, golden hour lighting',
    );
  });

  it('does not add the same chip twice (case-insensitive)', () => {
    const once = appendChip('a cat', 'Golden Hour Lighting');
    expect(appendChip(once, 'golden hour lighting')).toBe(once);
  });

  it('handles trailing punctuation before a chip', () => {
    expect(appendChip('a cat.', 'soft studio lighting')).toBe('a cat, soft studio lighting');
    expect(appendChip('a cat,', 'soft studio lighting')).toBe('a cat, soft studio lighting');
  });

  it('cleans the negative prompt', () => {
    expect(cleanNegative('  , blurry ,  text , ')).toBe('blurry , text');
    expect(cleanNegative('   ')).toBe('');
  });

  it('resets the English box only when it is an untouched translation', () => {
    expect(shouldResetEnglish({ english: 'a cat', translatedFrom: 'قطة', englishTouched: false })).toBe(true);
    expect(shouldResetEnglish({ english: 'a cat', translatedFrom: 'قطة', englishTouched: true })).toBe(false);
    expect(shouldResetEnglish({ english: 'a cat', translatedFrom: null, englishTouched: false })).toBe(false);
    expect(shouldResetEnglish({ english: '', translatedFrom: 'قطة', englishTouched: false })).toBe(false);
  });

  it('returns the trimmed prompt that is sent', () => {
    expect(sentPrompt('  a cat,   cinematic photo ')).toBe('a cat, cinematic photo');
  });
});
