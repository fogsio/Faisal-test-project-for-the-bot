import { describe, expect, it } from 'vitest';
import { SEED_MAX } from '../src/lib/constants';
import { batchSeeds, formatSeed, nextSeed, parseSeedInput, randomSeed, varySeed } from '../src/lib/seed';

describe('seeds', () => {
  it('creates random seeds inside the allowed range', () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.5)).toBe(Math.floor(0.5 * (SEED_MAX + 1)));
    expect(randomSeed(() => 0.999999999)).toBeLessThanOrEqual(SEED_MAX);
    expect(randomSeed(() => 0.999999999)).toBeGreaterThan(0);
  });

  it('parses valid seeds and rejects bad input', () => {
    expect(parseSeedInput('42')).toBe(42);
    expect(parseSeedInput(' 0 ')).toBe(0);
    expect(parseSeedInput(String(SEED_MAX))).toBe(SEED_MAX);
    expect(parseSeedInput(1234)).toBe(1234);

    expect(parseSeedInput('')).toBeNull();
    expect(parseSeedInput('   ')).toBeNull();
    expect(parseSeedInput('abc')).toBeNull();
    expect(parseSeedInput('-1')).toBeNull();
    expect(parseSeedInput('12.5')).toBeNull();
    expect(parseSeedInput('1e5')).toBeNull();
    expect(parseSeedInput(String(SEED_MAX + 1))).toBeNull();
    expect(parseSeedInput(Number.NaN)).toBeNull();
    expect(parseSeedInput(null)).toBeNull();
    expect(parseSeedInput(undefined)).toBeNull();
  });

  it('gives each image in a batch a different seed', () => {
    expect(batchSeeds(10, 4)).toEqual([10, 11, 12, 13]);
    expect(batchSeeds(100, 1)).toEqual([100]);
    expect(batchSeeds(SEED_MAX, 3)).toEqual([SEED_MAX, 0, 1]);
    expect(new Set(batchSeeds(500, 4)).size).toBe(4);
    expect(batchSeeds(5, 0)).toEqual([5]);
  });

  it('keeps the seed when locked and randomizes when unlocked', () => {
    expect(nextSeed(77, true, () => 0.1)).toBe(77);
    expect(nextSeed(77, false, () => 0.1)).toBe(randomSeed(() => 0.1));
    expect(nextSeed(77, false, () => 0.1)).not.toBe(77);
  });

  it('varies the seed and never returns the previous one', () => {
    expect(varySeed(5, () => 0.0001)).not.toBe(5);
    // Even if the random source keeps returning the previous seed, it moves on.
    let first = true;
    const stuck = () => {
      if (first) {
        first = false;
        return 5 / (SEED_MAX + 1);
      }
      return 5 / (SEED_MAX + 1);
    };
    expect(varySeed(5, stuck)).not.toBe(5);
    expect(varySeed(SEED_MAX, () => 0.99999999)).toBeLessThanOrEqual(SEED_MAX);
  });

  it('formats seeds for the input field', () => {
    expect(formatSeed(42)).toBe('42');
    expect(formatSeed(Number.NaN)).toBe('');
    expect(formatSeed(-3)).toBe('0');
    expect(formatSeed(SEED_MAX + 10)).toBe(String(SEED_MAX));
  });
});
