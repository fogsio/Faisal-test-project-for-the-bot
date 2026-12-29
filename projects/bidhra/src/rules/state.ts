import type { GameState, Plot, Stats } from './types';
import { PLOT_COUNT, START_COINS, START_PLOTS } from './content';
import { hash2 } from './time';

export function createEmptyStats(): Stats {
  return {
    planted: 0,
    harvested: 0,
    harvestedBySpecies: {},
    earned: 0,
    sold: 0,
    beeHarvests: 0,
    tended: 0,
    autoHarvests: 0,
    upgrades: 0,
    plots: 0,
    weatherSeen: { clear: 0, sun: 0, rain: 0, storm: 0, mist: 0 },
    seasonsSeen: { spring: 0, summer: 0, autumn: 0, winter: 0 },
  };
}

export function createPlots(): Plot[] {
  return Array.from({ length: PLOT_COUNT }, (_, i) => ({ unlocked: i < START_PLOTS, plant: null }));
}

export function createNewGame(now: number, seed?: number): GameState {
  const finalSeed = typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : hash2(Math.floor(now / 1000), 0x51f15e);
  return {
    v: 1,
    seed: finalSeed,
    createdAt: now,
    lastSeenAt: now,
    coins: START_COINS,
    xp: 0,
    plots: createPlots(),
    basket: {},
    upgrades: [],
    achievements: {},
    stats: createEmptyStats(),
    muted: false,
  };
}
