import type { GameState, Planted, Plot, Season, Stats, WeatherKind } from './types';
import { PLOT_COUNT, SPECIES_BY_ID, START_COINS, START_PLOTS, UPGRADES_BY_ID } from './content';
import { ACHIEVEMENTS_BY_ID } from './achievements';
import { createEmptyStats, createNewGame, createPlots } from './state';
import { WEATHER_KINDS } from './weather';
import { SEASON_ORDER } from './content';

export const SAVE_KEY = 'bidhra.save.v1';

export type SaveError = 'corrupt' | 'version';

export interface LoadResult {
  state: GameState;
  /** null when the save was read and accepted. */
  error: SaveError | null;
  /** True when a usable save was found. */
  loaded: boolean;
}

type Dict = Record<string, unknown>;

function isObj(v: unknown): v is Dict {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

function int(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return Math.floor(num(v, fallback, min, max));
}

function readPlots(raw: unknown, now: number): Plot[] {
  const base = createPlots();
  if (!Array.isArray(raw)) return base;
  for (let i = 0; i < PLOT_COUNT; i += 1) {
    const src = raw[i];
    const plot = base[i];
    if (!isObj(src)) continue;
    plot.unlocked = i < START_PLOTS ? true : src.unlocked === true;
    if (!plot.unlocked || !isObj(src.plant)) continue;
    const speciesId = src.plant.speciesId;
    if (typeof speciesId !== 'string' || !SPECIES_BY_ID[speciesId]) continue;
    const species = SPECIES_BY_ID[speciesId];
    const p = src.plant;
    const planted: Planted = {
      speciesId,
      progress: num(p.progress, 0, 0, 1e12),
      water: num(p.water, 100, 0, 100),
      harvests: int(p.harvests, 0, 0, Math.max(0, species.maxHarvests - 1)),
      plantedAt: num(p.plantedAt, now, 0),
      lastTendAt: num(p.lastTendAt, 0, 0),
    };
    plot.plant = planted;
  }
  return base;
}

function readBasket(raw: unknown): Record<string, number> {
  const basket: Record<string, number> = {};
  if (!isObj(raw)) return basket;
  for (const id of Object.keys(raw)) {
    if (!SPECIES_BY_ID[id]) continue;
    const n = int(raw[id], 0, 0, 1_000_000);
    if (n > 0) basket[id] = n;
  }
  return basket;
}

function readUpgrades(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && UPGRADES_BY_ID[id] && !out.includes(id)) out.push(id);
  }
  return out;
}

function readAchievements(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(raw)) return out;
  for (const id of Object.keys(raw)) {
    const when = raw[id];
    if (ACHIEVEMENTS_BY_ID[id] && typeof when === 'number' && Number.isFinite(when)) out[id] = Math.max(0, when);
  }
  return out;
}

function readStats(raw: unknown): Stats {
  const stats = createEmptyStats();
  if (!isObj(raw)) return stats;
  stats.planted = int(raw.planted, 0);
  stats.harvested = int(raw.harvested, 0);
  stats.earned = int(raw.earned, 0);
  stats.sold = int(raw.sold, 0);
  stats.beeHarvests = int(raw.beeHarvests, 0);
  stats.tended = int(raw.tended, 0);
  stats.autoHarvests = int(raw.autoHarvests, 0);
  stats.upgrades = int(raw.upgrades, 0);
  stats.plots = int(raw.plots, 0, 0, PLOT_COUNT - START_PLOTS);

  if (isObj(raw.harvestedBySpecies)) {
    for (const id of Object.keys(raw.harvestedBySpecies)) {
      if (SPECIES_BY_ID[id]) stats.harvestedBySpecies[id] = int(raw.harvestedBySpecies[id], 0);
    }
  }
  if (isObj(raw.weatherSeen)) {
    for (const k of WEATHER_KINDS) stats.weatherSeen[k as WeatherKind] = int(raw.weatherSeen[k], 0);
  }
  if (isObj(raw.seasonsSeen)) {
    for (const k of SEASON_ORDER) stats.seasonsSeen[k as Season] = int(raw.seasonsSeen[k], 0);
  }
  return stats;
}

export function serializeSave(state: GameState): string {
  return JSON.stringify(state);
}

/**
 * Reads save text. Never throws: broken text gives a fresh game and the error
 * 'corrupt'. Individual bad fields are repaired or reset to defaults.
 */
export function parseSave(text: string, now: number): LoadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { state: createNewGame(now), error: 'corrupt', loaded: false };
  }
  if (!isObj(data)) return { state: createNewGame(now), error: 'corrupt', loaded: false };
  if (data.v !== 1) {
    return { state: createNewGame(now), error: typeof data.v === 'number' ? 'version' : 'corrupt', loaded: false };
  }

  const seed = typeof data.seed === 'number' && Number.isFinite(data.seed) ? data.seed >>> 0 : undefined;
  const base = createNewGame(now, seed);
  const state: GameState = {
    ...base,
    createdAt: num(data.createdAt, now, 0),
    lastSeenAt: num(data.lastSeenAt, now, 0),
    coins: int(data.coins, START_COINS, 0, 1e15),
    xp: int(data.xp, 0, 0, 1e15),
    plots: readPlots(data.plots, now),
    basket: readBasket(data.basket),
    upgrades: readUpgrades(data.upgrades),
    achievements: readAchievements(data.achievements),
    stats: readStats(data.stats),
    muted: data.muted === true,
  };
  return { state, error: null, loaded: true };
}

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function loadSave(storage: SaveStorage | null | undefined, now: number): LoadResult {
  let text: string | null = null;
  if (storage) {
    try {
      text = storage.getItem(SAVE_KEY);
    } catch {
      text = null;
    }
  }
  if (text === null || text === undefined || text === '') {
    return { state: createNewGame(now), error: null, loaded: false };
  }
  return parseSave(text, now);
}

export function writeSave(storage: SaveStorage | null | undefined, state: GameState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, serializeSave(state));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage: SaveStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem?.(SAVE_KEY);
  } catch {
    // ignore storage errors (private mode, quota...)
  }
}

/** Text for the "export save" box. Plain JSON so it can be read and edited. */
export function exportSave(state: GameState): string {
  return serializeSave(state);
}

export function importSave(text: string, now: number): LoadResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return { state: createNewGame(now), error: 'corrupt', loaded: false };
  }
  return parseSave(text.trim(), now);
}
