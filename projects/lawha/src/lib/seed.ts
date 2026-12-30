import { SEED_MAX } from './constants';

/** Random integer seed in [0, SEED_MAX]. `rand` returns a number in [0, 1). */
export function randomSeed(rand: () => number = Math.random): number {
  const value = Math.floor(rand() * (SEED_MAX + 1));
  return Math.min(SEED_MAX, Math.max(0, value));
}

/**
 * Reads the seed field. Returns a whole number in [0, SEED_MAX], or null when
 * the input is not a valid seed.
 */
export function parseSeedInput(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const whole = Math.trunc(raw);
    if (whole < 0 || whole > SEED_MAX) return null;
    return whole;
  }
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 0 || value > SEED_MAX) return null;
  return value;
}

/** One seed per image in a batch: base, base + 1, base + 2 ... (wraps around). */
export function batchSeeds(baseSeed: number, count: number): number[] {
  const base = Math.min(SEED_MAX, Math.max(0, Math.trunc(baseSeed)));
  const total = Math.max(1, Math.trunc(count));
  const span = SEED_MAX + 1;
  const seeds: number[] = [];
  for (let i = 0; i < total; i += 1) seeds.push((base + i) % span);
  return seeds;
}

/** The seed for the next normal generation: the locked value, or a new random one. */
export function nextSeed(current: number, locked: boolean, rand: () => number = Math.random): number {
  return locked ? current : randomSeed(rand);
}

/** A new random seed that differs from the previous one (for "vary seed"). */
export function varySeed(previous: number, rand: () => number = Math.random): number {
  for (let i = 0; i < 8; i += 1) {
    const candidate = randomSeed(rand);
    if (candidate !== previous) return candidate;
  }
  return (previous + 1) % (SEED_MAX + 1);
}

/** Shows a seed value in a field; falls back to an empty string for bad input. */
export function formatSeed(value: number): string {
  return Number.isFinite(value) ? String(Math.min(SEED_MAX, Math.max(0, Math.trunc(value)))) : '';
}
