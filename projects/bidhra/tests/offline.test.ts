import { describe, expect, it } from 'vitest';
import { SPECIES_BY_ID } from '../src/rules/content';
import { advance, basketCount, isRipe, plant } from '../src/rules/engine';
import { BASE_OFFLINE_MS, MAX_OFFLINE_MS, deriveModifiers } from '../src/rules/modifiers';
import { T0, fresh, grant, sec, seedWithWeather } from './helpers';

const HOUR = 3_600_000;

describe('offline progress', () => {
  it('keeps growing from the saved timestamp and reports the time away', () => {
    const state = fresh(T0, seedWithWeather(T0, 'rain'));
    plant(state, 0, 'wheat', T0);
    const before = state.lastSeenAt;

    const report = advance(state, T0 + 2 * HOUR, { offline: true });

    expect(report.elapsedMs).toBe(2 * HOUR);
    expect(report.creditedMs).toBe(2 * HOUR);
    expect(report.capped).toBe(false);
    expect(state.lastSeenAt).toBe(T0 + 2 * HOUR);
    expect(state.lastSeenAt).toBeGreaterThan(before);
    expect(isRipe(SPECIES_BY_ID.wheat, state.plots[0].plant!)).toBe(true);
    expect(report.ripened).toBe(1);
  });

  it('caps offline time at 6 hours without upgrades, up to 24 hours with upgrades', () => {
    const cases: [string[], number][] = [
      [[], 6],
      [['barn'], 12],
      [['timekeeper'], 12],
      [['barn', 'timekeeper'], 18],
      [['barn', 'timekeeper', 'starGate'], 24],
    ];
    for (const [upgrades, hours] of cases) {
      const state = grant(fresh(T0), ...upgrades);
      expect(deriveModifiers(state).offlineCapMs).toBe(hours * HOUR);
      const report = advance(state, T0 + 100 * HOUR);
      expect(report.elapsedMs).toBe(100 * HOUR);
      expect(report.creditedMs).toBe(hours * HOUR);
      expect(report.capped).toBe(true);
    }
    expect(deriveModifiers(fresh()).offlineCapMs).toBe(BASE_OFFLINE_MS);
    expect(deriveModifiers(grant(fresh(), 'barn', 'timekeeper', 'starGate')).offlineCapMs).toBe(MAX_OFFLINE_MS);
  });

  it('capped progress equals exactly the capped time (6h away == 100h away)', () => {
    const a = fresh(T0, 99);
    const b = fresh(T0, 99);
    grant(a, 'harvestHelper', 'sprinkler', 'well');
    grant(b, 'harvestHelper', 'sprinkler', 'well');
    a.xp = 500;
    b.xp = 500;
    for (let i = 0; i < 3; i += 1) {
      plant(a, i, 'tomato', T0);
      plant(b, i, 'tomato', T0);
    }

    const ra = advance(a, T0 + 6 * HOUR);
    const rb = advance(b, T0 + 100 * HOUR);

    expect(ra.capped).toBe(false);
    expect(rb.capped).toBe(true);
    expect(rb.creditedMs).toBe(6 * HOUR);
    expect(b.basket).toEqual(a.basket);
    expect(b.stats.harvested).toBe(a.stats.harvested);
    expect(b.xp).toBe(a.xp);
    expect(b.plots.map((p) => p.plant?.progress ?? null)).toEqual(a.plots.map((p) => p.plant?.progress ?? null));
    expect(rb.crops).toBe(ra.crops);
  });

  it('the harvest helper gathers ripe crops while away and the merchant sells them', () => {
    const state = grant(fresh(T0, 3), 'harvestHelper', 'travelMerchant', 'marketStall', 'sprinkler', 'well');
    state.xp = 500;
    plant(state, 0, 'tomato', T0);
    const coinsAfterSeed = state.coins;

    const report = advance(state, T0 + 3 * HOUR, { offline: true });

    expect(report.crops).toBeGreaterThan(0);
    expect(report.coins).toBeGreaterThan(0);
    expect(state.stats.autoHarvests).toBe(4);
    expect(state.plots[0].plant).toBeNull();
    expect(basketCount(state)).toBe(0);
    // Market stall +15%, merchant pays 90%: floor(48 * 1.15 * 0.9) = 49 per crop.
    expect(state.basket).toEqual({});
    const soldEvents = report.events.filter((e) => e.type === 'autoSell');
    expect(soldEvents.length).toBeGreaterThanOrEqual(1);
    expect(soldEvents.reduce((sum, e) => sum + (e.coins ?? 0), 0)).toBe(report.coins);
    // 8 crops sold at 49 coins each.
    expect(report.coins).toBe(8 * 49);
    // Three hours away cover every season and several kinds of weather, so
    // achievement rewards are paid on top of the sale coins.
    const rewards = report.events.filter((e) => e.type === 'achievement').reduce((sum, e) => sum + (e.coins ?? 0), 0);
    expect(rewards).toBeGreaterThan(0);
    expect(state.coins).toBe(coinsAfterSeed + report.coins + rewards);
    expect(state.stats.earned).toBe(report.coins);
  });

  it('without the merchant, offline harvests wait in the basket', () => {
    const state = grant(fresh(T0, 3), 'harvestHelper', 'sprinkler', 'well');
    plant(state, 0, 'mint', T0);
    const coins = state.coins;

    const report = advance(state, T0 + 2 * HOUR);
    // Achievement rewards may add coins; no crop is sold automatically.
    expect(state.basket.mint).toBe(2);
    expect(state.stats.sold).toBe(0);
    expect(report.crops).toBe(2);
    expect(state.coins).toBeGreaterThanOrEqual(coins);
  });

  it('plants keep growing while away even without helpers', () => {
    const state = grant(fresh(T0, 5), 'sprinkler', 'well');
    state.xp = 5000; // level 5, sunflower unlocked
    plant(state, 0, 'sunflower', T0); // 380 s
    advance(state, T0 + 60 * sec(1));
    const early = state.plots[0].plant!.progress;
    expect(early).toBeGreaterThan(0);
    expect(isRipe(SPECIES_BY_ID.sunflower, state.plots[0].plant!)).toBe(false);

    advance(state, T0 + 60 * sec(1) + 15 * 60 * sec(1));
    expect(isRipe(SPECIES_BY_ID.sunflower, state.plots[0].plant!)).toBe(true);
  });

  it('handles zero elapsed time and a clock that moved backwards', () => {
    const state = fresh(T0);
    plant(state, 0, 'mint', T0);
    const p0 = state.plots[0].plant!.progress;
    const r0 = advance(state, T0);
    expect(r0.elapsedMs).toBe(0);
    expect(r0.creditedMs).toBe(0);
    expect(state.plots[0].plant!.progress).toBe(p0);

    const r1 = advance(state, T0 - 5_000);
    expect(r1.elapsedMs).toBe(0);
    expect(state.lastSeenAt).toBe(T0 - 5_000);
    expect(state.plots[0].plant!.progress).toBe(p0);
  });
});
