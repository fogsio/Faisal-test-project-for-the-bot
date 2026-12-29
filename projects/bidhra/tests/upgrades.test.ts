import { describe, expect, it } from 'vitest';
import { SPECIES_BY_ID, UPGRADES, UPGRADES_BY_ID } from '../src/rules/content';
import { buyUpgrade, plant, targetMs, tend } from '../src/rules/engine';
import { BASE_OFFLINE_MS, deriveModifiers, hasUpgrade } from '../src/rules/modifiers';
import { T0, fresh, grant } from './helpers';

describe('upgrade catalogue', () => {
  it('has 20+ upgrades with unique ids, real costs and valid requirements', () => {
    expect(UPGRADES.length).toBeGreaterThanOrEqual(20);
    const ids = new Set(UPGRADES.map((u) => u.id));
    expect(ids.size).toBe(UPGRADES.length);
    for (const u of UPGRADES) {
      expect(u.cost).toBeGreaterThan(0);
      expect(u.name.length).toBeGreaterThan(1);
      expect(u.desc.length).toBeGreaterThan(10);
      for (const req of u.requires ?? []) {
        expect(ids.has(req)).toBe(true);
        expect(req).not.toBe(u.id);
        // Requirements must be cheaper so the chain makes sense.
        expect(UPGRADES_BY_ID[req].cost).toBeLessThan(u.cost);
      }
    }
    // Every category has at least one upgrade.
    for (const cat of ['water', 'build', 'helper', 'tool', 'charm']) {
      expect(UPGRADES.some((u) => u.category === cat)).toBe(true);
    }
  });
});

describe('buying upgrades', () => {
  it('checks cost, ownership and requirements', () => {
    const state = fresh(T0);
    expect(buyUpgrade(state, 'nope', T0)).toMatchObject({ ok: false, reason: 'upgrade' });
    expect(buyUpgrade(state, 'scarecrow', T0)).toMatchObject({ ok: false, reason: 'requires' });
    expect(buyUpgrade(state, 'greenhouse', T0)).toMatchObject({ ok: false, reason: 'coins' });

    state.coins = 5000;
    expect(buyUpgrade(state, 'compostBin', T0).ok).toBe(true);
    expect(state.coins).toBe(4920);
    expect(hasUpgrade(state, 'compostBin')).toBe(true);
    expect(state.stats.upgrades).toBe(1);
    expect(buyUpgrade(state, 'compostBin', T0)).toMatchObject({ ok: false, reason: 'owned' });

    expect(buyUpgrade(state, 'scarecrow', T0).ok).toBe(true);
    expect(state.coins).toBe(4810);
    expect(state.upgrades).toEqual(['compostBin', 'scarecrow']);
  });
});

describe('upgrade effects', () => {
  it('defaults without upgrades', () => {
    expect(deriveModifiers(fresh(T0))).toEqual({
      growthMul: 1,
      seasonFloor: 0,
      weatherFloor: 0,
      stormFloor: 0,
      nightFactor: 0.8,
      sunBonus: 0,
      tendWater: 35,
      autoWaterRate: 0,
      waterDrainMul: 1,
      offlineCapMs: BASE_OFFLINE_MS,
      seedDiscount: 0,
      plotDiscount: 0,
      sellBonus: 0,
      nightSellBonus: 0,
      yieldBonus: 0,
      beeGrowth: 0,
      beeYieldChance: 0,
      autoHarvest: false,
      autoSell: false,
    });
  });

  it('maps every upgrade to its documented effect', () => {
    const m = (ids: string[]) => deriveModifiers(grant(fresh(T0), ...ids));
    expect(m(['compostBin']).growthMul).toBeCloseTo(1.1);
    expect(m(['compostBin', 'fertilizer']).growthMul).toBeCloseTo(1.25);
    expect(m(['drip'])).toMatchObject({ growthMul: 1.05, waterDrainMul: 0.65 });
    expect(m(['pond'])).toMatchObject({ growthMul: 1.05, waterDrainMul: 0.85 });
    expect(m(['drip', 'pond']).waterDrainMul).toBeCloseTo(0.5);
    expect(m(['greenhouse'])).toMatchObject({ growthMul: 1.1, seasonFloor: 0.9, weatherFloor: 1 });
    expect(m(['scarecrow']).stormFloor).toBe(1);
    expect(m(['lanterns']).nightFactor).toBe(1);
    expect(m(['lanterns', 'nightGuard']).nightFactor).toBe(1.15);
    expect(m(['sunCharm']).sunBonus).toBe(0.15);
    expect(m(['sprinkler']).autoWaterRate).toBeCloseTo(0.1);
    expect(m(['sprinkler', 'well']).autoWaterRate).toBeCloseTo(0.35);
    expect(m(['wateringCan']).tendWater).toBe(55);
    expect(m(['seedBox']).seedDiscount).toBe(0.1);
    expect(m(['wheelbarrow']).plotDiscount).toBe(0.15);
    expect(m(['marketStall']).sellBonus).toBe(0.15);
    expect(m(['moonCharm']).nightSellBonus).toBe(0.1);
    expect(m(['goldenSickle']).yieldBonus).toBe(1);
    expect(m(['beehive'])).toMatchObject({ beeGrowth: 0.15, beeYieldChance: 0.15 });
    expect(m(['beehive', 'beekeeper'])).toMatchObject({ beeGrowth: 0.3, beeYieldChance: 0.35 });
    expect(m(['beekeeper']).beeYieldChance).toBe(0);
    expect(m(['harvestHelper']).autoHarvest).toBe(true);
    expect(m(['travelMerchant']).autoSell).toBe(true);
    expect(m([]).autoHarvest).toBe(false);
  });

  it('offline cap grows by 6 hours per storage upgrade and stops at 24 hours', () => {
    const cap = (ids: string[]) => deriveModifiers(grant(fresh(T0), ...ids)).offlineCapMs / 3_600_000;
    expect(cap([])).toBe(6);
    expect(cap(['barn'])).toBe(12);
    expect(cap(['barn', 'timekeeper'])).toBe(18);
    expect(cap(['barn', 'timekeeper', 'starGate'])).toBe(24);
    expect(cap(['barn', 'timekeeper', 'starGate', 'barn'])).toBe(24);
  });
});

describe('tending by tapping', () => {
  it('adds water and a small growth bonus once per cooldown', () => {
    const state = fresh(T0);
    plant(state, 0, 'wheat', T0);
    const species = SPECIES_BY_ID.wheat;
    const target = targetMs(species, state.plots[0].plant!);
    const p = state.plots[0].plant!;
    p.water = 20;

    const t0 = T0 + 1000;
    expect(tend(state, 0, t0).ok).toBe(true);
    expect(p.water).toBe(55);
    expect(p.progress).toBeCloseTo(target * 0.02, 6);
    expect(state.stats.tended).toBe(1);

    // Too soon: water is added, but no bonus.
    const t1 = t0 + 5_000;
    p.water = 50;
    expect(tend(state, 0, t1).ok).toBe(true);
    expect(p.water).toBe(85);
    expect(p.progress).toBeCloseTo(target * 0.02, 6);
    expect(state.stats.tended).toBe(1);

    // After the cooldown the bonus applies again.
    const t2 = t0 + 15_000;
    tend(state, 0, t2);
    expect(p.progress).toBeCloseTo(target * 0.04, 6);
    expect(state.stats.tended).toBe(2);
    expect(p.water).toBe(100);
  });

  it('tending an empty, locked or ripe plot behaves safely', () => {
    const state = grant(fresh(T0), 'wateringCan');
    expect(tend(state, 0, T0)).toMatchObject({ ok: false, reason: 'empty' });
    expect(tend(state, 12, T0)).toMatchObject({ ok: false, reason: 'empty' });
    expect(tend(state, 99, T0)).toMatchObject({ ok: false, reason: 'empty' });

    plant(state, 0, 'mint', T0);
    const p = state.plots[0].plant!;
    p.water = 20;
    tend(state, 0, T0 + 1_000);
    expect(p.water).toBe(75); // 20 + 55 with the watering can
    // Ripen the plant: tending then only tops up water.
    p.progress = 45_000;
    tend(state, 0, T0 + 100_000);
    expect(p.progress).toBe(45_000);
    expect(p.water).toBe(100);
  });
});
