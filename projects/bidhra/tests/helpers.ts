import type { GameState, WeatherKind } from '../src/rules/types';
import { createNewGame } from '../src/rules/state';
import { GAME_HOUR_MS, WORLD_EPOCH } from '../src/rules/time';
import { weatherAt } from '../src/rules/weather';

/** World epoch is spring day 1, 06:00. */
export const T0 = WORLD_EPOCH;
export const sec = (n: number): number => n * 1000;
export const atHour = (hours: number): number => T0 + hours * GAME_HOUR_MS;
/** Noon of the first spring day. */
export const NOON = atHour(6);
/** 20:00 of the first spring day (night). */
export const NIGHT = atHour(14);

export function fresh(now: number = T0, seed = 123456): GameState {
  return createNewGame(now, seed);
}

/** Adds upgrades without paying for them (stats stay consistent). */
export function grant(state: GameState, ...ids: string[]): GameState {
  for (const id of ids) if (!state.upgrades.includes(id)) state.upgrades.push(id);
  state.stats.upgrades = state.upgrades.length;
  return state;
}

/** First seed (starting at 1) that gives the wanted weather at `now`. */
export function seedWithWeather(now: number, kind: WeatherKind): number {
  for (let s = 1; s < 20_000; s += 1) {
    if (weatherAt(s, now) === kind) return s;
  }
  throw new Error(`no seed found for weather ${kind}`);
}

/** First seed whose first six weather periods are only clear or mist (no weather achievements). */
export function calmSeed(): number {
  for (let s = 1; s < 50_000; s += 1) {
    let ok = true;
    for (let p = 0; p < 6; p += 1) {
      const w = weatherAt(s, T0 + p * 80_000);
      if (w !== 'clear' && w !== 'mist') {
        ok = false;
        break;
      }
    }
    if (ok) return s;
  }
  throw new Error('no calm seed found');
}

/** First seed whose weather at `now` does not water the soil (not rain/storm). */
export function drySeed(now: number): number {
  for (let s = 1; s < 20_000; s += 1) {
    const w = weatherAt(s, now);
    if (w !== 'rain' && w !== 'storm') return s;
  }
  throw new Error('no dry seed found');
}
