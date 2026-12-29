import type { GameState, Modifiers } from './types';

export const BASE_OFFLINE_MS = 6 * 3_600_000;
export const MAX_OFFLINE_MS = 24 * 3_600_000;
export const NIGHT_FACTOR = 0.8;
export const NIGHT_GUARD_FACTOR = 1.15;
export const BASE_TEND_WATER = 35;

export function hasUpgrade(state: GameState, id: string): boolean {
  return state.upgrades.includes(id);
}

/** All gameplay bonuses that come from owned upgrades. Pure and deterministic. */
export function deriveModifiers(state: GameState): Modifiers {
  const u = (id: string): boolean => state.upgrades.includes(id);
  const capHours = 6 + (u('barn') ? 6 : 0) + (u('timekeeper') ? 6 : 0) + (u('starGate') ? 6 : 0);

  return {
    growthMul:
      1 +
      (u('compostBin') ? 0.1 : 0) +
      (u('fertilizer') ? 0.15 : 0) +
      (u('greenhouse') ? 0.1 : 0) +
      (u('drip') ? 0.05 : 0) +
      (u('pond') ? 0.05 : 0),
    seasonFloor: u('greenhouse') ? 0.9 : 0,
    weatherFloor: u('greenhouse') ? 1 : 0,
    stormFloor: u('scarecrow') ? 1 : 0,
    nightFactor: u('lanterns') ? (u('nightGuard') ? NIGHT_GUARD_FACTOR : 1) : NIGHT_FACTOR,
    sunBonus: u('sunCharm') ? 0.15 : 0,
    tendWater: BASE_TEND_WATER + (u('wateringCan') ? 20 : 0),
    autoWaterRate: (u('sprinkler') ? 0.1 : 0) + (u('well') ? 0.25 : 0),
    waterDrainMul: 1 - (u('drip') ? 0.35 : 0) - (u('pond') ? 0.15 : 0),
    offlineCapMs: Math.min(MAX_OFFLINE_MS, capHours * 3_600_000),
    seedDiscount: u('seedBox') ? 0.1 : 0,
    plotDiscount: u('wheelbarrow') ? 0.15 : 0,
    sellBonus: u('marketStall') ? 0.15 : 0,
    nightSellBonus: u('moonCharm') ? 0.1 : 0,
    yieldBonus: u('goldenSickle') ? 1 : 0,
    beeGrowth: u('beehive') ? 0.15 + (u('beekeeper') ? 0.15 : 0) : 0,
    beeYieldChance: u('beehive') ? 0.15 + (u('beekeeper') ? 0.2 : 0) : 0,
    autoHarvest: u('harvestHelper'),
    autoSell: u('travelMerchant'),
  };
}
