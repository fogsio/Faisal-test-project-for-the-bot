import type { Season } from './types';
import { SEASON_ORDER } from './content';

/** Real milliseconds that make one in-game hour. A full game day is 16 real minutes. */
export const GAME_HOUR_MS = 40_000;
/** One game day. */
export const DAY_MS = GAME_HOUR_MS * 24;
/** Each season lasts two game days (32 real minutes); a year is 4 seasons. */
export const SEASON_HOURS = 48;
/** The world clock starts on the first spring morning. */
export const WORLD_EPOCH = Date.UTC(2026, 2, 20, 6, 0, 0);

export function gameHoursAt(now: number): number {
  return (now - WORLD_EPOCH) / GAME_HOUR_MS;
}

/** Hour inside the current game day, 0..24. The world clock starts at 06:00. */
export function hourOfDay(now: number): number {
  const h = (gameHoursAt(now) + 6) % 24;
  return h < 0 ? h + 24 : h;
}

/** Day number since the world epoch, starting at 1. */
export function dayNumber(now: number): number {
  return Math.floor(gameHoursAt(now) / 24) + 1;
}

export function seasonAt(now: number): Season {
  const total = Math.floor(gameHoursAt(now) / SEASON_HOURS);
  const index = ((total % 4) + 4) % 4;
  return SEASON_ORDER[index];
}

/** Which day of the current season (0 or 1). */
export function dayOfSeason(now: number): number {
  return ((Math.floor(gameHoursAt(now) / 24) % 2) + 2) % 2;
}

/** Years passed since the epoch, starting at 1. */
export function yearNumber(now: number): number {
  return Math.floor(Math.floor(gameHoursAt(now) / SEASON_HOURS) / 4) + 1;
}

export function seasonEndsAt(now: number): number {
  const hours = gameHoursAt(now);
  const next = (Math.floor(hours / SEASON_HOURS) + 1) * SEASON_HOURS;
  return WORLD_EPOCH + next * GAME_HOUR_MS;
}

export function isNightAt(now: number): boolean {
  const h = hourOfDay(now);
  return h >= 20 || h < 5;
}

export type DayPhase = 'night' | 'dawn' | 'day' | 'dusk';

export function dayPhaseAt(now: number): DayPhase {
  const h = hourOfDay(now);
  if (h < 5 || h >= 20) return 'night';
  if (h < 7) return 'dawn';
  if (h < 18) return 'day';
  return 'dusk';
}

export const DAY_PHASE_NAMES: Record<DayPhase, string> = {
  night: 'ليل',
  dawn: 'فجر',
  day: 'نهار',
  dusk: 'غروب',
};

/** Small deterministic PRNG (mulberry32). Returns a function giving [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash two integers into a 32-bit seed. */
export function hash2(a: number, b: number): number {
  let h = (a | 0) ^ Math.imul(b | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic roll in [0, 1) from a few integer inputs. */
export function roll01(seed: number, a: number, b: number, c: number): number {
  return mulberry32(hash2(hash2(seed, a), hash2(b, c)))();
}
