import { describe, expect, it } from 'vitest';
import { SPECIES_BY_ID } from '../src/rules/content';
import { advance, growthRate, plant } from '../src/rules/engine';
import { deriveModifiers } from '../src/rules/modifiers';
import { seasonAt } from '../src/rules/time';
import {
  SEASON_WEATHER_WEIGHTS,
  WEATHER_EVAP,
  WEATHER_KINDS,
  WEATHER_PERIOD_MS,
  WEATHER_WATERS,
  effectiveWeather,
  sameWeatherPeriod,
  weatherAt,
  weatherEndsAt,
  weatherPeriodIndex,
} from '../src/rules/weather';
import { NIGHT, NOON, T0, atHour, drySeed, fresh, grant, sec, seedWithWeather } from './helpers';

describe('weather clock', () => {
  it('keeps the same weather inside one 80 second period and changes between periods', () => {
    const start = T0 + WEATHER_PERIOD_MS * 5;
    expect(WEATHER_PERIOD_MS).toBe(80_000);
    expect(weatherEndsAt(start)).toBe(start + WEATHER_PERIOD_MS);
    expect(sameWeatherPeriod(start, start + WEATHER_PERIOD_MS - 1)).toBe(true);
    expect(sameWeatherPeriod(start, start + WEATHER_PERIOD_MS)).toBe(false);
    expect(weatherPeriodIndex(start)).toBe(5);

    for (let seed = 1; seed < 30; seed += 1) {
      expect(weatherAt(seed, start)).toBe(weatherAt(seed, start + 79_000));
      expect(weatherAt(seed, T0)).toBe(weatherAt(seed, T0));
    }
    // Across many periods and seeds every kind of weather appears.
    const seen = new Set<string>();
    for (let i = 0; i < 400; i += 1) seen.add(weatherAt(1234, T0 + i * WEATHER_PERIOD_MS));
    expect([...seen].sort()).toEqual([...WEATHER_KINDS].sort());
  });

  it('follows the seasons: summer is sunnier, winter is mistier, spring is rainier', () => {
    const share = (startHour: number, kind: string): number => {
      let hits = 0;
      let total = 0;
      for (let seed = 1; seed <= 150; seed += 1) {
        for (let p = 0; p < 24; p += 1) {
          const t = atHour(startHour + p * 2) + 1000;
          if (weatherAt(seed, t) === kind) hits += 1;
          total += 1;
        }
      }
      return hits / total;
    };
    // Season starts: spring 0h, summer 48h, autumn 96h, winter 144h.
    expect(seasonAt(atHour(48))).toBe('summer');
    expect(seasonAt(atHour(144))).toBe('winter');
    expect(share(48, 'sun')).toBeGreaterThan(share(144, 'sun') + 0.15);
    expect(share(144, 'mist')).toBeGreaterThan(share(48, 'mist') + 0.1);
    expect(share(0, 'rain')).toBeGreaterThan(share(48, 'rain') + 0.05);
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      const total = WEATHER_KINDS.reduce((s, k) => s + SEASON_WEATHER_WEIGHTS[season][k], 0);
      expect(total).toBeGreaterThan(0);
    }
  });
});

describe('weather effects', () => {
  it('sunshine only counts by day: a sunny night is clear weather', () => {
    expect(effectiveWeather('sun', NOON)).toBe('sun');
    expect(effectiveWeather('sun', NIGHT)).toBe('clear');
    expect(effectiveWeather('rain', NIGHT)).toBe('rain');
    expect(effectiveWeather('mist', NOON)).toBe('mist');
  });

  it('only rain and storms water the soil', () => {
    expect(WEATHER_WATERS).toEqual({ clear: false, sun: false, rain: true, storm: true, mist: false });
    expect(WEATHER_EVAP.sun).toBeGreaterThan(WEATHER_EVAP.clear);
    expect(WEATHER_EVAP.clear).toBeGreaterThan(WEATHER_EVAP.mist);
  });

  it('rain fills every planted plot and storms do too', () => {
    for (const kind of ['rain', 'storm'] as const) {
      const t = T0 + WEATHER_PERIOD_MS * 40;
      const seed = seedWithWeather(t, kind);
      const state = fresh(t, seed);
      plant(state, 0, 'wheat', t);
      state.plots[0].plant!.water = 5;
      advance(state, t + sec(20));
      expect(weatherAt(seed, t)).toBe(kind);
      expect(state.plots[0].plant!.water).toBe(100);
    }
  });

  it('sun dries the soil faster than mist (one 20 second step)', () => {
    const t = T0 + WEATHER_PERIOD_MS * 40;
    const run = (kind: 'sun' | 'mist'): number => {
      const seed = seedWithWeather(t, kind);
      const state = fresh(t, seed);
      plant(state, 0, 'wheat', t);
      const p = state.plots[0].plant!;
      p.water = 100;
      advance(state, t + sec(20));
      return p.water;
    };
    const sunLeft = run('sun');
    const mistLeft = run('mist');
    expect(mistLeft).toBeLessThan(100);
    expect(sunLeft).toBeLessThan(mistLeft - 2);
    // Expected loss for wheat (thirst 1.2): 20 s / (600 s * 1.2) * 100 * evaporation.
    expect(sunLeft).toBeCloseTo(100 - (20 / 720) * 100 * 1.6, 0);
    expect(mistLeft).toBeCloseTo(100 - (20 / 720) * 100 * 0.5, 0);
  });

  it('storms slow wheat unless a scarecrow or greenhouse protects it', () => {
    const wheat = SPECIES_BY_ID.wheat;
    const base = deriveModifiers(fresh(T0));
    const clearRate = growthRate(wheat, base, 'spring', 'clear', false, 100);
    const stormRate = growthRate(wheat, base, 'spring', 'storm', false, 100);
    expect(clearRate).toBeCloseTo(1.1, 5);
    expect(stormRate).toBeCloseTo(1.1 * 0.85, 5);

    const withScarecrow = deriveModifiers(grant(fresh(T0), 'scarecrow'));
    expect(growthRate(wheat, withScarecrow, 'spring', 'storm', false, 100)).toBeCloseTo(1.1, 5);

    const withGreenhouse = deriveModifiers(grant(fresh(T0), 'greenhouse'));
    expect(growthRate(wheat, withGreenhouse, 'spring', 'storm', false, 100)).toBeCloseTo(1.1 * 1.1, 5);
  });

  it('records seen weather on plots while time passes', () => {
    const seed = 77;
    const state = fresh(T0, seed);
    plant(state, 0, 'mint', T0);
    const seen = new Set<string>();
    let t = T0;
    for (let i = 0; i < 30; i += 1) {
      t += sec(80);
      advance(state, t);
      seen.add(weatherAt(seed, t - sec(40)));
    }
    const total = WEATHER_KINDS.reduce((sum, k) => sum + state.stats.weatherSeen[k], 0);
    expect(total).toBeGreaterThan(0);
    expect(seen.size).toBeGreaterThan(1);
    expect(state.stats.weatherSeen.rain + state.stats.weatherSeen.sun + state.stats.weatherSeen.clear).toBeGreaterThan(0);
    // drySeed helper never picks rain or storm.
    expect(['rain', 'storm']).not.toContain(weatherAt(drySeed(T0 + 1000), T0 + 1000));
  });
});
