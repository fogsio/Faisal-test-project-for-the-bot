import { describe, expect, it } from 'vitest';
import { PLOT_COSTS, PLOT_COUNT, SPECIES_BY_ID, START_COINS, START_PLOTS } from '../src/rules/content';
import {
  advance,
  basketCount,
  buyPlot,
  buyUpgrade,
  harvest,
  harvestAll,
  nextPlotCost,
  plant,
  plotCostFor,
  seedCostFor,
  sell,
  sellAll,
  sellPriceFor,
  unlockedPlotCount,
} from '../src/rules/engine';
import { levelFromXp, levelInfo, xpForLevel } from '../src/rules/progress';
import { createNewGame } from '../src/rules/state';
import { NIGHT, NOON, T0, fresh, grant, sec } from './helpers';

describe('new game', () => {
  it('starts with coins, six open plots and no plants', () => {
    const state = fresh(T0);
    expect(state.coins).toBe(START_COINS);
    expect(state.plots).toHaveLength(PLOT_COUNT);
    expect(unlockedPlotCount(state)).toBe(START_PLOTS);
    expect(state.plots.every((p) => p.plant === null)).toBe(true);
    expect(state.basket).toEqual({});
    expect(levelFromXp(state.xp)).toBe(1);
    expect(state.achievements).toEqual({});
  });
});

describe('planting', () => {
  it('takes the seed price and refuses impossible plantings without side effects', () => {
    const state = fresh(T0);
    const res = plant(state, 0, 'mint', T0);
    expect(res.ok).toBe(true);
    // Seed price, then the 'firstSeed' reward (+10) is paid at once.
    expect(state.coins).toBe(START_COINS - 5 + 10);
    expect(state.plots[0].plant).toMatchObject({ speciesId: 'mint', progress: 0, water: 100, harvests: 0 });
    expect(state.stats.planted).toBe(1);

    // occupied
    expect(plant(state, 0, 'mint', T0)).toMatchObject({ ok: false, reason: 'occupied' });
    // locked plot
    expect(plant(state, 10, 'mint', T0)).toMatchObject({ ok: false, reason: 'locked' });
    // level locked species
    expect(plant(state, 1, 'olive', T0)).toMatchObject({ ok: false, reason: 'level' });
    // unknown species and plot
    expect(plant(state, 1, 'banana', T0)).toMatchObject({ ok: false, reason: 'species' });
    expect(plant(state, 99, 'mint', T0)).toMatchObject({ ok: false, reason: 'plot' });

    // not enough coins
    state.coins = 3;
    expect(plant(state, 1, 'mint', T0)).toMatchObject({ ok: false, reason: 'coins' });
    expect(state.coins).toBe(3);
    expect(state.plots[1].plant).toBeNull();
    expect(state.stats.planted).toBe(1);
  });

  it('applies the seed box discount', () => {
    const state = grant(fresh(T0), 'seedBox');
    expect(seedCostFor(state, 'wheat')).toBe(11); // ceil(12 * 0.9)
    plant(state, 0, 'wheat', T0);
    expect(state.coins).toBe(START_COINS - 11 + 10); // +10 firstSeed reward
  });

  it('unlocks species with the player level', () => {
    const state = fresh(T0);
    state.xp = xpForLevel(5);
    state.coins = 1000;
    expect(plant(state, 0, 'sunflower', T0).ok).toBe(true); // level 5
    expect(plant(state, 1, 'pumpkin', T0)).toMatchObject({ ok: false, reason: 'level' }); // level 6
  });
});

describe('harvest and basket', () => {
  it('harvest gives the species yield and xp, and only when ripe', () => {
    const state = grant(fresh(T0, 2), 'sprinkler', 'well');
    plant(state, 0, 'basil', T0);
    expect(harvest(state, 0, T0)).toMatchObject({ ok: false, reason: 'notRipe' });
    advance(state, T0 + sec(6 * 60));
    const res = harvest(state, 0, T0 + sec(6 * 60));
    expect(res.ok).toBe(true);
    expect(res.count).toBe(2);
    expect(state.basket.basil).toBe(2);
    expect(state.plots[0].plant).toBeNull();
    expect(state.xp).toBe(SPECIES_BY_ID.basil.xp);
    expect(harvest(state, 0, T0 + sec(6 * 60))).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('the golden sickle adds one crop to every harvest', () => {
    const state = grant(fresh(T0, 2), 'sprinkler', 'well', 'goldenSickle');
    plant(state, 0, 'basil', T0);
    advance(state, T0 + sec(6 * 60));
    const res = harvest(state, 0, T0 + sec(6 * 60));
    expect(res.count).toBe(3);
    expect(state.basket.basil).toBe(3);
  });

  it('harvestAll gathers every ripe plot once', () => {
    const state = grant(fresh(T0, 2), 'sprinkler', 'well');
    plant(state, 0, 'mint', T0);
    plant(state, 1, 'mint', T0);
    plant(state, 2, 'wheat', T0); // 180 s
    advance(state, T0 + sec(100)); // mint (45 s) is ripe, wheat is not
    const res = harvestAll(state, T0 + sec(100));
    expect(res.ok).toBe(true);
    expect(res.count).toBe(2);
    expect(res.crops).toBe(4);
    expect(basketCount(state)).toBe(4);
    expect(state.plots[2].plant).not.toBeNull();
    expect(harvestAll(state, T0 + sec(100)).ok).toBe(false);
  });
});

describe('selling', () => {
  it('sells at the species price and with the market stall bonus', () => {
    const state = fresh(T0);
    state.basket.tomato = 3;
    expect(sellPriceFor(state, 'tomato', NOON)).toBe(48);
    const res = sell(state, 'tomato', 2, NOON);
    expect(res.ok).toBe(true);
    expect(res.coins).toBe(96);
    expect(state.coins).toBe(START_COINS + 96);
    expect(state.basket.tomato).toBe(1);
    expect(state.stats.sold).toBe(2);
    expect(state.stats.earned).toBe(96);

    const stall = grant(fresh(T0), 'marketStall');
    stall.basket.tomato = 1;
    expect(sellPriceFor(stall, 'tomato', NOON)).toBe(Math.floor(48 * 1.15));
    const all = sellAll(stall, NOON);
    expect(all.coins).toBe(55);
    expect(stall.basket).toEqual({});
    expect(sellAll(stall, NOON)).toMatchObject({ ok: false, reason: 'none' });
  });

  it('the moon charm raises night prices only', () => {
    const state = grant(fresh(T0), 'moonCharm');
    expect(sellPriceFor(state, 'tomato', NOON)).toBe(48);
    expect(sellPriceFor(state, 'tomato', NIGHT)).toBe(Math.floor(48 * 1.1));
    const stacked = grant(fresh(T0), 'moonCharm', 'marketStall');
    expect(sellPriceFor(stacked, 'tomato', NIGHT)).toBe(Math.floor(48 * 1.25));
  });

  it('never sells more crops than the basket holds', () => {
    const state = fresh(T0);
    state.basket.mint = 1;
    expect(sell(state, 'mint', 5, NOON).coins).toBe(11);
    expect(state.basket.mint).toBeUndefined();
    expect(sell(state, 'mint', 1, NOON)).toMatchObject({ ok: false, reason: 'count' });
    expect(sell(state, 'nope', 1, NOON)).toMatchObject({ ok: false, reason: 'species' });
  });
});

describe('plots', () => {
  it('walks up the price list and stops at 18 plots', () => {
    const state = fresh(T0);
    state.coins = 1_000_000;
    expect(PLOT_COSTS).toHaveLength(PLOT_COUNT - START_PLOTS);
    for (let i = START_PLOTS; i < PLOT_COUNT; i += 1) {
      expect(nextPlotCost(state)).toBe(PLOT_COSTS[i - START_PLOTS]);
      const res = buyPlot(state, T0);
      expect(res.ok).toBe(true);
      expect(res.index).toBe(i);
      expect(state.plots[i].unlocked).toBe(true);
    }
    expect(unlockedPlotCount(state)).toBe(PLOT_COUNT);
    expect(nextPlotCost(state)).toBeNull();
    expect(buyPlot(state, T0)).toMatchObject({ ok: false, reason: 'max' });
    expect(state.stats.plots).toBe(PLOT_COUNT - START_PLOTS);
  });

  it('applies the wheelbarrow discount and refuses when coins are short', () => {
    const cheap = grant(fresh(T0), 'wheelbarrow');
    expect(plotCostFor(cheap, 6)).toBe(Math.ceil(45 * 0.85));
    cheap.coins = plotCostFor(cheap, 6)! - 1;
    expect(buyPlot(cheap, T0)).toMatchObject({ ok: false, reason: 'coins' });
    expect(cheap.plots[6].unlocked).toBe(false);
    cheap.coins += 1;
    expect(buyPlot(cheap, T0).ok).toBe(true);
    expect(cheap.coins).toBe(0);
  });
});

describe('levels', () => {
  it('maps xp to levels monotonically with a cap', () => {
    expect(xpForLevel(1)).toBe(0);
    for (let l = 2; l <= 12; l += 1) {
      expect(xpForLevel(l)).toBeGreaterThan(xpForLevel(l - 1));
      expect(levelFromXp(xpForLevel(l))).toBe(l);
      expect(levelFromXp(xpForLevel(l) - 1)).toBe(l - 1);
    }
    expect(levelFromXp(10_000_000)).toBe(12);
    expect(levelInfo(0)).toEqual({ level: 1, into: 0, need: xpForLevel(2), max: false });
    expect(levelInfo(1e9)).toEqual({ level: 12, into: 0, need: 0, max: true });
  });

  it('make new games deterministic for a given seed', () => {
    const a = createNewGame(T0, 42);
    const b = createNewGame(T0 + 999, 42);
    expect(a.seed).toBe(42);
    expect(b.seed).toBe(42);
    expect(createNewGame(T0).seed).not.toBe(createNewGame(T0 + 1000).seed);
  });

  it('a full start sequence works with real functions only: plant -> advance -> harvest -> sell -> buy', () => {
    const state = fresh(T0, 11);
    plant(state, 0, 'mint', T0);
    advance(state, T0 + sec(180));
    const h = harvest(state, 0, T0 + sec(180));
    expect(h.ok).toBe(true);
    expect(state.basket.mint).toBe(2);
    const before = state.coins;
    const s = sellAll(state, T0 + sec(180));
    expect(s.ok).toBe(true);
    expect(s.coins).toBe(22);
    expect(state.coins).toBe(before + 22);
    expect(sellAll(state, T0 + sec(180)).ok).toBe(false);
    // Planting the first seed gave the 'firstSeed' reward (+10).
    expect(state.achievements.firstSeed).toBeDefined();
    expect(state.achievements.firstHarvest).toBeDefined();
    // Enough coins for the first upgrade after one harvest, whatever the weather was.
    state.coins = 80;
    expect(buyUpgrade(state, 'compostBin', T0 + sec(180)).ok).toBe(true);
    expect(state.coins).toBe(0);
  });
});
