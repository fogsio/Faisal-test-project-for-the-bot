import type { Season, WeatherKind } from './types';
import { hash2, gameHoursAt, isNightAt, mulberry32, GAME_HOUR_MS, WORLD_EPOCH } from './time';

/** Weather lasts two game hours (80 real seconds); it is derived from seed and time. */
export const WEATHER_HOURS = 2;
export const WEATHER_PERIOD_MS = WEATHER_HOURS * GAME_HOUR_MS;

export const WEATHER_KINDS: WeatherKind[] = ['clear', 'sun', 'rain', 'storm', 'mist'];

/** Base growth multiplier of each weather for species without their own preference. */
export const WEATHER_BASE_GROWTH: Record<WeatherKind, number> = {
  clear: 1,
  sun: 1.2,
  rain: 1.1,
  storm: 0.85,
  mist: 1,
};

/** Rain and storms water every plot to full. */
export const WEATHER_WATERS: Record<WeatherKind, boolean> = {
  clear: false,
  sun: false,
  rain: true,
  storm: true,
  mist: false,
};

/** How fast soil water evaporates in each weather. */
export const WEATHER_EVAP: Record<WeatherKind, number> = {
  clear: 1,
  sun: 1.6,
  rain: 0.3,
  storm: 0.5,
  mist: 0.5,
};

export const SEASON_WEATHER_WEIGHTS: Record<Season, Record<WeatherKind, number>> = {
  spring: { clear: 30, sun: 20, rain: 28, storm: 10, mist: 12 },
  summer: { clear: 23, sun: 42, rain: 12, storm: 8, mist: 15 },
  autumn: { clear: 22, sun: 15, rain: 26, storm: 17, mist: 20 },
  winter: { clear: 18, sun: 12, rain: 18, storm: 12, mist: 40 },
};

/** Index of the weather period that contains `now`. */
export function weatherPeriodIndex(now: number): number {
  return Math.floor(gameHoursAt(now) / WEATHER_HOURS);
}

/** Weather for the period that contains `now`. 24 weather periods make one season. */
export function weatherAt(seed: number, now: number): WeatherKind {
  const period = weatherPeriodIndex(now);
  const seasonIndex = ((Math.floor(period / 24) % 4) + 4) % 4;
  const seasonKey = (['spring', 'summer', 'autumn', 'winter'] as Season[])[seasonIndex] ?? 'spring';
  const weights = SEASON_WEATHER_WEIGHTS[seasonKey];
  const total = WEATHER_KINDS.reduce((sum, k) => sum + weights[k], 0);
  let roll = mulberry32(hash2(seed, period))() * total;
  for (const kind of WEATHER_KINDS) {
    roll -= weights[kind];
    if (roll < 0) return kind;
  }
  return 'clear';
}

/**
 * Sun only shines by day: a sunny period during the night behaves like clear
 * weather (rules and display both use this).
 */
export function effectiveWeather(weather: WeatherKind, now: number): WeatherKind {
  return weather === 'sun' && isNightAt(now) ? 'clear' : weather;
}

/** Weather that actually affects growth and drawing at `now`. */
export function weatherNow(seed: number, now: number): WeatherKind {
  return effectiveWeather(weatherAt(seed, now), now);
}

/** When the current weather period ends. */
export function weatherEndsAt(now: number): number {
  const period = weatherPeriodIndex(now);
  return WORLD_EPOCH + (period + 1) * WEATHER_PERIOD_MS;
}

/** True if `now` is in the same weather period as `then`. */
export function sameWeatherPeriod(then: number, now: number): boolean {
  return weatherPeriodIndex(then) === weatherPeriodIndex(now);
}
