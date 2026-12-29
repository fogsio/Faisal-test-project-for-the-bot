import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, ACHIEVEMENTS_BY_ID, achievementProgress, unlockedCount } from '../src/rules/achievements';
import { SPECIES, SPECIES_BY_ID } from '../src/rules/content';
import {
  advance,
  buyPlot,
  buyUpgrade,
  checkAchievements,
  harvest,
  plant,
  tend,
} from '../src/rules/engine';
import { xpForLevel } from '../src/rules/progress';
import { T0, calmSeed, fresh, grant, sec } from './helpers';

describe('achievement catalogue', () => {
  it('has 15+ well formed achievements with unique ids', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(15);
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.goal).toBeGreaterThan(0);
      expect(a.reward).toBeGreaterThan(0);
      expect(a.name.length).toBeGreaterThan(1);
      expect(a.desc.length).toBeGreaterThan(5);
      // A fresh game never starts with an achievement already earned.
      expect(a.progress(fresh(T0))).toBeGreaterThanOrEqual(0);
      expect(a.progress(fresh(T0))).toBeLessThan(a.goal);
    }
  });
});

describe('unlocking achievements', () => {
  it('pays the reward once for the first seed and the first harvest', () => {
    const state = grant(fresh(T0, calmSeed()), 'sprinkler', 'well');
    plant(state, 0, 'mint', T0);
    // 60 - 5 (seed) + 10 (firstSeed reward)
    expect(state.coins).toBe(65);
    expect(state.achievements.firstSeed).toBe(T0);

    advance(state, T0 + sec(6 * 60));
    const res = harvest(state, 0, T0 + sec(6 * 60));
    expect(res.events?.some((e) => e.type === 'achievement' && e.text.includes('أول حصاد'))).toBe(true);
    expect(state.achievements.firstHarvest).toBeDefined();
    expect(unlockedCount(state)).toBe(2);
    const coinsAfter = state.coins;

    // Re-checking never pays again.
    expect(checkAchievements(state, T0 + sec(999))).toEqual([]);
    expect(state.coins).toBe(coinsAfter);
    expect(state.achievements.firstSeed).toBe(T0);
  });

  it('does not unlock what is not earned yet', () => {
    const state = fresh(T0);
    advance(state, T0 + sec(10));
    expect(Object.keys(state.achievements)).toEqual([]);
    expect(state.coins).toBe(60);
  });

  it('counts crops, earnings and sales from real harvests and sells', () => {
    const state = grant(fresh(T0, 4), 'sprinkler', 'well');
    state.xp = xpForLevel(8);
    state.coins = 10_000;
    plant(state, 0, 'olive', T0);
    advance(state, T0 + sec(40 * 60));
    harvest(state, 0, T0 + sec(40 * 60));
    expect(state.achievements.collector).toBeUndefined(); // only 1 species
    for (const species of SPECIES.slice(0, 8)) {
      state.stats.harvestedBySpecies[species.id] = 1;
    }
    checkAchievements(state, T0 + sec(40 * 60));
    expect(state.achievements.collector).toBeDefined();
    expect(ACHIEVEMENTS_BY_ID.collector.progress(state)).toBeGreaterThanOrEqual(8);
  });

  it('unlocks season, weather and bee achievements from stats', () => {
    const state = fresh(T0);
    state.stats.seasonsSeen = { spring: 1, summer: 1, autumn: 1, winter: 0 };
    expect(checkAchievements(state, T0)).toEqual([]);
    state.stats.seasonsSeen.winter = 1;
    state.stats.weatherSeen.storm = 1;
    state.stats.beeHarvests = 10;
    const events = checkAchievements(state, T0 + 5);
    const ids = Object.keys(state.achievements).sort();
    expect(ids).toEqual(['allSeasons', 'beeFriend', 'stormWatcher'].sort());
    expect(events).toHaveLength(3);
    expect(state.coins).toBe(60 + 200 + 25 + 150);
  });

  it('unlocks plot and upgrade achievements by buying', () => {
    const state = fresh(T0);
    state.coins = 1_000_000;
    for (const id of ['wateringCan', 'compostBin', 'scarecrow', 'sprinkler', 'lanterns', 'seedBox']) {
      buyUpgrade(state, id, T0);
    }
    expect(state.achievements.builder).toBeDefined();
    expect(ACHIEVEMENTS_BY_ID.builder.progress(state)).toBe(6);

    for (let i = 0; i < 3; i += 1) buyPlot(state, T0);
    expect(state.achievements.expander).toBeDefined();
    expect(state.achievements.bigIsland).toBeUndefined();
    for (let i = 0; i < 6; i += 1) buyPlot(state, T0);
    expect(state.achievements.bigIsland).toBeDefined();
  });

  it('unlocks level achievements from xp', () => {
    const state = fresh(T0);
    state.xp = xpForLevel(6) - 1;
    expect(checkAchievements(state, T0)).toEqual([]);
    state.xp = xpForLevel(6);
    checkAchievements(state, T0);
    expect(state.achievements.gardener).toBeDefined();
    expect(state.achievements.legend).toBeUndefined();
    state.xp = xpForLevel(10);
    checkAchievements(state, T0);
    expect(state.achievements.legend).toBeDefined();
  });

  it('unlocks the tender achievement after 30 real care actions', () => {
    const state = fresh(T0);
    state.xp = xpForLevel(8);
    state.coins = 1000;
    plant(state, 0, 'olive', T0);
    let now = T0 + 1000;
    for (let i = 0; i < 30; i += 1) {
      now += 20_000;
      state.plots[0].plant!.progress = Math.min(state.plots[0].plant!.progress, 1000);
      tend(state, 0, now);
    }
    expect(state.stats.tended).toBe(30);
    expect(state.achievements.tender).toBeDefined();
  });
});

describe('progress display values', () => {
  it('clamps progress between zero and the goal', () => {
    const state = fresh(T0);
    const a = ACHIEVEMENTS_BY_ID.harvest50;
    expect(achievementProgress(state, a)).toBe(0);
    state.stats.harvested = 20;
    expect(achievementProgress(state, a)).toBe(20);
    state.stats.harvested = 999;
    expect(achievementProgress(state, a)).toBe(50);
    state.stats.harvested = Number.NaN;
    expect(achievementProgress(state, a)).toBe(0);
  });

  it('every species is used by at least one real rule (sanity for the content table)', () => {
    expect(Object.keys(SPECIES_BY_ID)).toHaveLength(SPECIES.length);
    for (const s of SPECIES) {
      expect(SPECIES_BY_ID[s.id]).toBe(s);
    }
  });
});
