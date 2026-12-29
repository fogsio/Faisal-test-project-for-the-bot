import type {
  AdvanceReport,
  GameEvent,
  GameState,
  Modifiers,
  Planted,
  Season,
  Species,
  WeatherKind,
} from './types';
import { PLOT_COSTS, SPECIES_BY_ID, START_PLOTS, UPGRADES_BY_ID } from './content';
import { isNightAt, roll01, seasonAt } from './time';
import { WEATHER_BASE_GROWTH, WEATHER_EVAP, WEATHER_WATERS, effectiveWeather, weatherAt } from './weather';
import { deriveModifiers } from './modifiers';
import { ACHIEVEMENTS } from './achievements';
import { levelFromXp } from './progress';

/** Offline and online time are simulated in these small steps for consistency. */
export const CHUNK_MS = 20_000;
/** A tend bonus is given at most once per this interval. */
export const TEND_COOLDOWN_MS = 15_000;
/** Each paid tend bonus adds this fraction of the current growth target. */
export const TEND_BONUS_RATIO = 0.02;
/** Seconds a thirst-1 plant stays watered in clear weather. */
export const BASE_WATER_LIFE_S = 600;
/** Auto-sell by the travelling merchant pays this share of the market price. */
export const AUTO_SELL_FACTOR = 0.9;

export type FailReason =
  | 'plot'
  | 'species'
  | 'upgrade'
  | 'locked'
  | 'occupied'
  | 'empty'
  | 'notRipe'
  | 'level'
  | 'coins'
  | 'owned'
  | 'requires'
  | 'max'
  | 'none'
  | 'count';

export interface ActionResult {
  ok: boolean;
  reason?: FailReason;
  coins?: number;
  events?: GameEvent[];
}

export interface HarvestResult extends ActionResult {
  speciesId?: string;
  count?: number;
  bee?: boolean;
}

export interface AdvanceOptions {
  /** Marks the call as "coming back after being away" (same cap applies). */
  offline?: boolean;
}

export interface HarvestAllResult {
  ok: boolean;
  reason?: FailReason;
  count: number;
  crops: number;
  events: GameEvent[];
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Growth target of the current cycle: first growth or a regrow cycle. */
export function targetMs(species: Species, plant: Planted): number {
  return plant.harvests === 0 || !species.regrowMs ? species.growMs : species.regrowMs;
}

export function isRipe(species: Species, plant: Planted): boolean {
  return plant.progress >= targetMs(species, plant);
}

/** 0-based growth stage index (0 = seed, stages-1 = ripe). */
export function stageIndex(species: Species, plant: Planted): number {
  const total = targetMs(species, plant);
  const ratio = Math.min(1, Math.max(0, plant.progress / total));
  return Math.min(species.stages - 1, Math.floor(ratio * species.stages));
}

export function growthProgress(species: Species, plant: Planted): number {
  return Math.min(1, Math.max(0, plant.progress / targetMs(species, plant)));
}

export function seedCostFor(state: GameState, speciesId: string): number {
  const species = SPECIES_BY_ID[speciesId];
  if (!species) return 0;
  const mods = deriveModifiers(state);
  return Math.ceil(species.seedCost * (1 - mods.seedDiscount));
}

export function nextPlotIndex(state: GameState): number {
  return state.plots.findIndex((p) => !p.unlocked);
}

export function plotCostFor(state: GameState, index: number): number | null {
  if (index < START_PLOTS || index >= START_PLOTS + PLOT_COSTS.length) return null;
  const mods = deriveModifiers(state);
  return Math.ceil(PLOT_COSTS[index - START_PLOTS] * (1 - mods.plotDiscount));
}

export function nextPlotCost(state: GameState): number | null {
  const index = nextPlotIndex(state);
  return index === -1 ? null : plotCostFor(state, index);
}

export function unlockedPlotCount(state: GameState): number {
  return state.plots.filter((p) => p.unlocked).length;
}

/** Market price of one crop, including upgrades and the night charm. */
export function sellPriceFor(state: GameState, speciesId: string, now: number): number {
  const species = SPECIES_BY_ID[speciesId];
  if (!species) return 0;
  const mods = deriveModifiers(state);
  const bonus = mods.sellBonus + (isNightAt(now) ? mods.nightSellBonus : 0);
  return Math.floor(species.sellPrice * (1 + bonus));
}

/** Total number of crops waiting in the basket. */
export function basketCount(state: GameState): number {
  let total = 0;
  for (const id of Object.keys(state.basket)) {
    if (SPECIES_BY_ID[id] && state.basket[id] > 0) total += state.basket[id];
  }
  return total;
}

/** Coins you get for selling the whole basket at `now`. */
export function basketValue(state: GameState, now: number, factor = 1): number {
  let total = 0;
  for (const id of Object.keys(state.basket)) {
    const n = state.basket[id];
    if (!SPECIES_BY_ID[id] || !(n > 0)) continue;
    total += Math.floor(sellPriceFor(state, id, now) * factor) * n;
  }
  return total;
}

export function upgradeRequiresMet(state: GameState, upgradeId: string): boolean {
  const upgrade = UPGRADES_BY_ID[upgradeId];
  if (!upgrade) return false;
  return (upgrade.requires ?? []).every((r) => state.upgrades.includes(r));
}

/**
 * Growth speed multiplier for one plant right now (before water is applied).
 * Pure function so the rules can be unit tested without any timers.
 */
export function growthRate(
  species: Species,
  mods: Modifiers,
  season: Season,
  weather: WeatherKind,
  night: boolean,
  water: number,
): number {
  let seasonMul = species.seasons[season];
  if (mods.seasonFloor > 0) seasonMul = Math.max(seasonMul, mods.seasonFloor);

  let weatherMul = species.weather[weather] ?? WEATHER_BASE_GROWTH[weather];
  if (weather === 'storm' && mods.stormFloor > 0) weatherMul = Math.max(weatherMul, mods.stormFloor);
  if (mods.weatherFloor > 0) weatherMul = Math.max(weatherMul, mods.weatherFloor);

  let speed = seasonMul * weatherMul * mods.growthMul;
  if (weather === 'sun' && mods.sunBonus > 0) speed *= 1 + mods.sunBonus;
  if (night) speed *= mods.nightFactor;
  if (species.beeLover && mods.beeGrowth > 0) speed *= 1 + mods.beeGrowth;
  if (water <= 0) speed *= species.dryPenalty;
  return Math.min(speed, 4);
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

/** Unlocks every achievement whose goal is met and pays its reward. */
export function checkAchievements(state: GameState, now: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const a of ACHIEVEMENTS) {
    if (state.achievements[a.id] !== undefined) continue;
    if (a.progress(state) >= a.goal) {
      state.achievements[a.id] = now;
      state.coins += a.reward;
      events.push({ type: 'achievement', text: `إنجاز جديد: ${a.name} (+${a.reward} عملة)`, coins: a.reward });
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Time simulation
// ---------------------------------------------------------------------------

interface ChunkResult {
  ripened: number;
  crops: number;
  coins: number;
  events: GameEvent[];
}

function harvestPlot(
  state: GameState,
  plotId: number,
  mods: Modifiers,
  auto: boolean,
): { speciesId: string; count: number; bee: boolean } | null {
  const plot = state.plots[plotId];
  const plant = plot?.plant;
  if (!plot || !plant) return null;
  const species = SPECIES_BY_ID[plant.speciesId];
  if (!species) {
    plot.plant = null;
    return null;
  }
  if (plant.progress < targetMs(species, plant)) return null;

  let count = species.yield + mods.yieldBonus;
  let bee = false;
  if (species.beeLover && mods.beeYieldChance > 0) {
    const roll = roll01(state.seed, plotId + 1, plant.harvests, Math.floor(plant.plantedAt) + 7);
    if (roll < mods.beeYieldChance) {
      count += 1;
      bee = true;
      state.stats.beeHarvests += 1;
    }
  }

  state.basket[species.id] = (state.basket[species.id] ?? 0) + count;
  state.stats.harvested += count;
  state.stats.harvestedBySpecies[species.id] = (state.stats.harvestedBySpecies[species.id] ?? 0) + 1;
  state.xp += species.xp;
  if (auto) state.stats.autoHarvests += 1;

  if (species.regrowMs && plant.harvests + 1 < species.maxHarvests) {
    plant.harvests += 1;
    plant.progress = 0;
  } else {
    plot.plant = null;
  }
  return { speciesId: species.id, count, bee };
}

function autoSellBasket(state: GameState, now: number): { coins: number; count: number } {
  const count = basketCount(state);
  if (count === 0) return { coins: 0, count: 0 };
  const coins = basketValue(state, now, AUTO_SELL_FACTOR);
  state.basket = {};
  state.coins += coins;
  state.stats.sold += count;
  state.stats.earned += coins;
  return { coins, count };
}

function stepChunk(state: GameState, t: number, dt: number, mods: Modifiers): ChunkResult {
  const season = seasonAt(t);
  const rawWeather = weatherAt(state.seed, t);
  const weather = effectiveWeather(rawWeather, t);
  const night = isNightAt(t);
  state.stats.weatherSeen[rawWeather] += 1;
  state.stats.seasonsSeen[season] += 1;

  const secs = dt / 1000;
  let ripened = 0;
  let crops = 0;

  for (let i = 0; i < state.plots.length; i += 1) {
    const plot = state.plots[i];
    if (!plot.unlocked || !plot.plant) continue;
    const species = SPECIES_BY_ID[plot.plant.speciesId];
    if (!species) {
      plot.plant = null;
      continue;
    }
    const plant = plot.plant;

    if (WEATHER_WATERS[weather]) {
      plant.water = 100;
    } else {
      const drainPerSec = (100 / (BASE_WATER_LIFE_S * species.thirst)) * WEATHER_EVAP[weather] * mods.waterDrainMul;
      plant.water = Math.min(100, Math.max(0, plant.water + (mods.autoWaterRate - drainPerSec) * secs));
    }

    const target = targetMs(species, plant);
    if (plant.progress >= target) {
      if (mods.autoHarvest) {
        const picked = harvestPlot(state, i, mods, true);
        if (picked) crops += picked.count;
      }
      continue;
    }

    const rate = growthRate(species, mods, season, weather, night, plant.water);
    plant.progress = Math.min(target, plant.progress + dt * rate);
    if (plant.progress >= target) ripened += 1;
  }

  let coins = 0;
  const events: GameEvent[] = [];
  if (mods.autoSell) {
    const sold = autoSellBasket(state, t);
    if (sold.count > 0) {
      coins += sold.coins;
      events.push({ type: 'autoSell', text: `التاجر المتجول باع ${sold.count} محصولًا (+${sold.coins} عملة)`, coins: sold.coins, count: sold.count });
    }
  }
  return { ripened, crops, coins, events };
}

/**
 * Moves the game forward to `now`. Plants grow in real time, crops ripen and
 * helpers work. Time between `lastSeenAt` and `now` is capped by the offline
 * limit (6 hours at the start, up to 24 hours with upgrades).
 */
export function advance(state: GameState, now: number, opts: AdvanceOptions = {}): AdvanceReport {
  const mods = deriveModifiers(state);
  const elapsed = Math.max(0, now - state.lastSeenAt);
  const credited = Math.min(elapsed, mods.offlineCapMs);
  const report: AdvanceReport = {
    elapsedMs: elapsed,
    creditedMs: credited,
    capped: elapsed > mods.offlineCapMs,
    coins: 0,
    crops: 0,
    ripened: 0,
    events: [],
  };
  void opts;

  let t = state.lastSeenAt;
  const end = state.lastSeenAt + credited;
  while (t < end) {
    const dt = Math.min(CHUNK_MS, end - t);
    const r = stepChunk(state, t, dt, mods);
    report.ripened += r.ripened;
    report.crops += r.crops;
    report.coins += r.coins;
    report.events.push(...r.events);
    t += dt;
  }

  state.lastSeenAt = now;
  report.events.push(...checkAchievements(state, now));
  return report;
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function plant(state: GameState, plotId: number, speciesId: string, now: number): ActionResult {
  const plot = state.plots[plotId];
  const species = SPECIES_BY_ID[speciesId];
  if (!plot) return { ok: false, reason: 'plot' };
  if (!species) return { ok: false, reason: 'species' };
  if (!plot.unlocked) return { ok: false, reason: 'locked' };
  if (plot.plant) return { ok: false, reason: 'occupied' };
  if (levelFromXp(state.xp) < species.unlockLevel) return { ok: false, reason: 'level' };
  const cost = seedCostFor(state, speciesId);
  if (state.coins < cost) return { ok: false, reason: 'coins' };

  state.coins -= cost;
  plot.plant = { speciesId, progress: 0, water: 100, harvests: 0, plantedAt: now, lastTendAt: 0 };
  state.stats.planted += 1;
  return { ok: true, coins: -cost, events: checkAchievements(state, now) };
}

export function tend(state: GameState, plotId: number, now: number): ActionResult {
  const plot = state.plots[plotId];
  if (!plot || !plot.unlocked || !plot.plant) return { ok: false, reason: 'empty' };
  const species = SPECIES_BY_ID[plot.plant.speciesId];
  if (!species) return { ok: false, reason: 'species' };
  const mods = deriveModifiers(state);
  const plantObj = plot.plant;

  plantObj.water = Math.min(100, plantObj.water + mods.tendWater);

  const target = targetMs(species, plantObj);
  const canCare = plantObj.progress < target && now >= plantObj.lastTendAt && now - plantObj.lastTendAt >= TEND_COOLDOWN_MS;
  if (canCare) {
    plantObj.progress = Math.min(target, plantObj.progress + target * TEND_BONUS_RATIO);
    plantObj.lastTendAt = now;
    state.stats.tended += 1;
  }
  return { ok: true, events: checkAchievements(state, now) };
}

export function harvest(state: GameState, plotId: number, now: number): HarvestResult {
  const plot = state.plots[plotId];
  if (!plot || !plot.plant) return { ok: false, reason: 'empty' };
  const mods = deriveModifiers(state);
  const picked = harvestPlot(state, plotId, mods, false);
  if (!picked) return { ok: false, reason: 'notRipe' };
  return { ok: true, ...picked, events: checkAchievements(state, now) };
}

/** Harvests every ripe plot. Returns total crops and coins are not involved. */
export function harvestAll(state: GameState, now: number): HarvestAllResult {
  const mods = deriveModifiers(state);
  let count = 0;
  let crops = 0;
  for (let i = 0; i < state.plots.length; i += 1) {
    const plot = state.plots[i];
    if (!plot.unlocked || !plot.plant) continue;
    const species = SPECIES_BY_ID[plot.plant.speciesId];
    if (!species || !isRipe(species, plot.plant)) continue;
    const picked = harvestPlot(state, i, mods, false);
    if (picked) {
      count += 1;
      crops += picked.count;
    }
  }
  if (count === 0) return { ok: false, reason: 'none', count: 0, crops: 0, events: [] };
  return { ok: true, count, crops, events: checkAchievements(state, now) };
}

export function sell(state: GameState, speciesId: string, count: number, now: number): ActionResult {
  const available = state.basket[speciesId] ?? 0;
  const species = SPECIES_BY_ID[speciesId];
  if (!species) return { ok: false, reason: 'species' };
  const n = Math.min(available, Math.max(0, Math.floor(count)));
  if (n <= 0) return { ok: false, reason: 'count' };
  const coins = sellPriceFor(state, speciesId, now) * n;
  state.basket[speciesId] = available - n;
  if (state.basket[speciesId] <= 0) delete state.basket[speciesId];
  state.coins += coins;
  state.stats.sold += n;
  state.stats.earned += coins;
  return { ok: true, coins, events: checkAchievements(state, now) };
}

export function sellAll(state: GameState, now: number): ActionResult {
  const count = basketCount(state);
  if (count === 0) return { ok: false, reason: 'none', coins: 0 };
  const coins = basketValue(state, now, 1);
  state.basket = {};
  state.coins += coins;
  state.stats.sold += count;
  state.stats.earned += coins;
  return { ok: true, coins, events: checkAchievements(state, now) };
}

export function buyPlot(state: GameState, now: number): ActionResult & { index?: number } {
  const index = nextPlotIndex(state);
  if (index === -1) return { ok: false, reason: 'max' };
  const cost = plotCostFor(state, index);
  if (cost === null) return { ok: false, reason: 'max' };
  if (state.coins < cost) return { ok: false, reason: 'coins' };
  state.coins -= cost;
  state.plots[index].unlocked = true;
  state.stats.plots += 1;
  return { ok: true, coins: -cost, index, events: checkAchievements(state, now) };
}

export function buyUpgrade(state: GameState, upgradeId: string, now: number): ActionResult {
  const upgrade = UPGRADES_BY_ID[upgradeId];
  if (!upgrade) return { ok: false, reason: 'upgrade' };
  if (state.upgrades.includes(upgradeId)) return { ok: false, reason: 'owned' };
  if (!upgradeRequiresMet(state, upgradeId)) return { ok: false, reason: 'requires' };
  if (state.coins < upgrade.cost) return { ok: false, reason: 'coins' };
  state.coins -= upgrade.cost;
  state.upgrades.push(upgradeId);
  state.stats.upgrades += 1;
  return { ok: true, coins: -upgrade.cost, events: checkAchievements(state, now) };
}
