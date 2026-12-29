import { describe, expect, it } from 'vitest';
import { SPECIES, SPECIES_BY_ID } from '../src/rules/content';
import { deriveModifiers } from '../src/rules/modifiers';
import {
  advance,
  growthRate,
  harvest,
  isRipe,
  plant,
  stageIndex,
  targetMs,
} from '../src/rules/engine';
import {
  DAY_MS,
  SEASON_HOURS,
  dayNumber,
  dayPhaseAt,
  hourOfDay,
  isNightAt,
  seasonAt,
} from '../src/rules/time';
import { weatherAt } from '../src/rules/weather';
import { NIGHT, NOON, T0, atHour, drySeed, fresh, grant, sec, seedWithWeather } from './helpers';

describe('world clock', () => {
  it('starts on a spring morning', () => {
    expect(hourOfDay(T0)).toBe(6);
    expect(dayNumber(T0)).toBe(1);
    expect(seasonAt(T0)).toBe('spring');
    expect(dayPhaseAt(T0)).toBe('dawn');
    expect(dayPhaseAt(NOON)).toBe('day');
    expect(dayPhaseAt(NIGHT)).toBe('night');
  });

  it('cycles seasons every 48 game hours', () => {
    expect(seasonAt(atHour(SEASON_HOURS - 1))).toBe('spring');
    expect(seasonAt(atHour(SEASON_HOURS))).toBe('summer');
    expect(seasonAt(atHour(SEASON_HOURS * 2))).toBe('autumn');
    expect(seasonAt(atHour(SEASON_HOURS * 3))).toBe('winter');
    expect(seasonAt(atHour(SEASON_HOURS * 4))).toBe('spring');
    expect(seasonAt(atHour(SEASON_HOURS * 8 + 5))).toBe('spring');
  });

  it('counts game days and marks night between 20:00 and 05:00', () => {
    expect(dayNumber(T0 + DAY_MS)).toBe(2);
    expect(isNightAt(atHour(13))).toBe(false); // 19:00
    expect(isNightAt(atHour(14))).toBe(true); // 20:00
    expect(isNightAt(atHour(22))).toBe(true); // 04:00 next day
    expect(isNightAt(atHour(23))).toBe(false); // 05:00
  });
});

describe('growthRate (pure)', () => {
  const mods = deriveModifiers(fresh());
  const mint = SPECIES_BY_ID.mint;
  const tomato = SPECIES_BY_ID.tomato;
  const mushroom = SPECIES_BY_ID.mushroom;
  const cactus = SPECIES_BY_ID.cactus;
  const basil = SPECIES_BY_ID.basil;

  it('uses the season multiplier of the species', () => {
    expect(growthRate(mint, mods, 'spring', 'clear', false, 100)).toBeCloseTo(1.2, 5);
    expect(growthRate(mint, mods, 'winter', 'clear', false, 100)).toBeCloseTo(0.6, 5);
    expect(growthRate(tomato, mods, 'summer', 'clear', false, 100)).toBeCloseTo(1.25, 5);
  });

  it('uses weather preferences and the base weather growth', () => {
    expect(growthRate(tomato, mods, 'summer', 'sun', false, 100)).toBeCloseTo(1.25 * 1.2, 5);
    expect(growthRate(mint, mods, 'spring', 'rain', false, 100)).toBeCloseTo(1.2 * 1.1, 5);
    expect(growthRate(mint, mods, 'spring', 'storm', false, 100)).toBeCloseTo(1.2 * 0.85, 5);
    expect(growthRate(mushroom, mods, 'autumn', 'sun', false, 100)).toBeCloseTo(1.35 * 0.55, 5);
    expect(growthRate(mushroom, mods, 'autumn', 'mist', false, 100)).toBeCloseTo(1.35 * 1.35, 5);
  });

  it('slows down at night and stops almost completely on dry soil', () => {
    expect(growthRate(tomato, mods, 'summer', 'clear', true, 100)).toBeCloseTo(1.25 * 0.8, 5);
    expect(growthRate(mint, mods, 'spring', 'clear', false, 0)).toBeCloseTo(1.2 * 0.15, 5);
    expect(growthRate(cactus, mods, 'summer', 'clear', false, 0)).toBeCloseTo(1.25 * 0.6, 5);
  });

  it('applies upgrade modifiers', () => {
    const withCompost = deriveModifiers(grant(fresh(), 'compostBin'));
    expect(growthRate(mint, withCompost, 'spring', 'clear', false, 100)).toBeCloseTo(1.2 * 1.1, 5);

    const lit = deriveModifiers(grant(fresh(), 'lanterns'));
    expect(growthRate(tomato, lit, 'summer', 'clear', true, 100)).toBeCloseTo(1.25, 5);

    const guard = deriveModifiers(grant(fresh(), 'lanterns', 'nightGuard'));
    expect(growthRate(tomato, guard, 'summer', 'clear', true, 100)).toBeCloseTo(1.25 * 1.15, 5);

    const greenhouse = deriveModifiers(grant(fresh(), 'greenhouse'));
    // Greenhouse lifts bad weather and bad seasons to at least 1.0 / 0.9.
    expect(growthRate(mushroom, greenhouse, 'summer', 'sun', false, 100)).toBeCloseTo(0.9 * 1.0 * 1.1, 5);
    expect(growthRate(mint, greenhouse, 'winter', 'clear', false, 100)).toBeCloseTo(0.9 * 1.1, 5);
    // Good seasons are not lowered.
    expect(growthRate(tomato, greenhouse, 'summer', 'clear', false, 100)).toBeCloseTo(1.25 * 1.1, 5);

    const scarecrow = deriveModifiers(grant(fresh(), 'scarecrow'));
    expect(growthRate(mint, scarecrow, 'spring', 'storm', false, 100)).toBeCloseTo(1.2, 5);

    const sunCharm = deriveModifiers(grant(fresh(), 'sunCharm'));
    expect(growthRate(mint, sunCharm, 'spring', 'sun', false, 100)).toBeCloseTo(1.2 * 1.2 * 1.15, 5);

    const hive = deriveModifiers(grant(fresh(), 'beehive'));
    expect(growthRate(basil, hive, 'spring', 'clear', false, 100)).toBeCloseTo(1.15 * 1.15, 5);
    expect(growthRate(mint, hive, 'spring', 'clear', false, 100)).toBeCloseTo(1.2, 5);
  });
});

describe('growth in real time', () => {
  it('a mint seed ripens after enough real time and not before', () => {
    const state = fresh(T0, seedWithWeather(T0, 'rain'));
    expect(plant(state, 0, 'mint', T0).ok).toBe(true);

    advance(state, T0 + sec(5));
    const plantObj = state.plots[0].plant!;
    expect(plantObj.progress).toBeGreaterThan(0);
    expect(plantObj.progress).toBeLessThan(targetMs(SPECIES_BY_ID.mint, plantObj));
    expect(isRipe(SPECIES_BY_ID.mint, plantObj)).toBe(false);

    advance(state, T0 + sec(200));
    expect(isRipe(SPECIES_BY_ID.mint, state.plots[0].plant!)).toBe(true);
    // Progress never goes past the target.
    expect(state.plots[0].plant!.progress).toBe(SPECIES_BY_ID.mint.growMs);
  });

  it('stageIndex walks through every stage and ends ripe', () => {
    const species = SPECIES_BY_ID.tomato;
    const base = { speciesId: 'tomato', water: 100, harvests: 0, plantedAt: T0, lastTendAt: 0 };
    const stages = [0, 0.1, 0.3, 0.6, 0.99, 1].map((r) => stageIndex(species, { ...base, progress: species.growMs * r }));
    expect(stages).toEqual([0, 0, 1, 2, 3, 3]);
  });

  it('every species has 3 or 4 stages and sane numbers', () => {
    expect(SPECIES.length).toBeGreaterThanOrEqual(8);
    const ids = new Set<string>();
    for (const s of SPECIES) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      expect([3, 4]).toContain(s.stages);
      expect(s.growMs).toBeGreaterThan(0);
      expect(s.sellPrice).toBeGreaterThan(s.seedCost);
      expect(s.yield).toBeGreaterThanOrEqual(1);
      expect(s.unlockLevel).toBeGreaterThanOrEqual(1);
      expect(s.quirk.length).toBeGreaterThan(5);
      for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
        expect(s.seasons[season]).toBeGreaterThan(0);
      }
    }
    // Different species have different grow times.
    expect(new Set(SPECIES.map((s) => s.growMs)).size).toBe(SPECIES.length);
  });

  it('multi-harvest species regrow and stop after maxHarvests', () => {
    const state = grant(fresh(T0, 7), 'sprinkler', 'well');
    state.xp = 500; // level 3, tomato is unlocked
    const start = T0;
    expect(plant(state, 0, 'tomato', start).ok).toBe(true);

    let now = start;
    for (let round = 1; round <= 4; round += 1) {
      now += sec(20 * 60);
      advance(state, now);
      const res = harvest(state, 0, now);
      expect(res.ok).toBe(true);
      expect(res.count).toBe(2);
      if (round < 4) {
        // Still planted, regrowing.
        expect(state.plots[0].plant).not.toBeNull();
        expect(state.plots[0].plant!.harvests).toBe(round);
        expect(state.plots[0].plant!.progress).toBe(0);
        expect(harvest(state, 0, now).reason).toBe('notRipe');
      } else {
        expect(state.plots[0].plant).toBeNull();
      }
    }
    expect(state.basket.tomato).toBe(8);
    expect(state.stats.harvestedBySpecies.tomato).toBe(4);
    expect(state.stats.harvested).toBe(8);
    expect(state.xp).toBe(500 + 4 * SPECIES_BY_ID.tomato.xp);
  });

  it('rain waters every plot to full', () => {
    const rainTime = T0 + sec(80) * 3; // start of a weather period
    const seed = seedWithWeather(rainTime, 'rain');
    const state = fresh(T0, seed);
    state.xp = 500;
    plant(state, 0, 'tomato', T0);
    state.plots[0].plant!.water = 12;
    expect(weatherAt(seed, rainTime)).toBe('rain');
    advance(state, rainTime + sec(10));
    expect(state.plots[0].plant!.water).toBe(100);
  });

  it('dry soil grows much slower than wet soil (same seed and time)', () => {
    const now = NOON;
    const seed = drySeed(now);
    const wet = fresh(now, seed);
    const dry = fresh(now, seed);
    plant(wet, 0, 'wheat', now);
    plant(dry, 0, 'wheat', now);
    dry.plots[0].plant!.water = 0;
    advance(wet, now + sec(20));
    advance(dry, now + sec(20));
    expect(weatherAt(seed, now)).not.toBe('rain');
    const wetGain = wet.plots[0].plant!.progress;
    const dryGain = dry.plots[0].plant!.progress;
    expect(wetGain).toBeGreaterThan(0);
    expect(dryGain).toBeGreaterThan(0);
    expect(wetGain / dryGain).toBeGreaterThan(3);
  });
});
