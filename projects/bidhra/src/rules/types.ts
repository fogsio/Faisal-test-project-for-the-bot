// Shared game types. Rules modules never touch the DOM or the canvas.

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type WeatherKind = 'clear' | 'sun' | 'rain' | 'storm' | 'mist';
export type PlantShape =
  | 'herb'
  | 'grain'
  | 'root'
  | 'flower'
  | 'bush'
  | 'mushroom'
  | 'cactus'
  | 'melon'
  | 'palm'
  | 'tree';
export type UpgradeCategory = 'water' | 'build' | 'helper' | 'tool' | 'charm';

export interface SpeciesPalette {
  stem: string;
  leaf: string;
  leaf2: string;
  fruit: string;
  fruit2: string;
}

export interface Species {
  id: string;
  name: string;
  shape: PlantShape;
  /** 3 or 4 growth stages. */
  stages: 3 | 4;
  /** Real milliseconds to ripen at growth speed 1.0. */
  growMs: number;
  /** Time to bear fruit again after a harvest (multi-harvest species only). */
  regrowMs?: number;
  /** How many times one planted seed can be harvested. */
  maxHarvests: number;
  seedCost: number;
  sellPrice: number;
  /** Crops per harvest before upgrades. */
  yield: number;
  /** Water lasts (base seconds * thirst) before the soil is dry. */
  thirst: number;
  /** Growth speed while the soil is completely dry. */
  dryPenalty: number;
  xp: number;
  unlockLevel: number;
  seasons: Record<Season, number>;
  weather: Partial<Record<WeatherKind, number>>;
  /** Flowers and fruiting plants that gain from a beehive. */
  beeLover?: boolean;
  quirk: string;
  palette: SpeciesPalette;
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  category: UpgradeCategory;
  cost: number;
  requires?: string[];
}

export interface Planted {
  speciesId: string;
  /** Growth accumulated toward the current target (growMs or regrowMs). */
  progress: number;
  /** Water in the soil, 0..100. */
  water: number;
  /** Harvests done since planting (0 while the first crop grows). */
  harvests: number;
  plantedAt: number;
  lastTendAt: number;
}

export interface Plot {
  unlocked: boolean;
  plant: Planted | null;
}

export interface Stats {
  planted: number;
  harvested: number;
  harvestedBySpecies: Record<string, number>;
  earned: number;
  sold: number;
  beeHarvests: number;
  tended: number;
  autoHarvests: number;
  upgrades: number;
  plots: number;
  weatherSeen: Record<WeatherKind, number>;
  seasonsSeen: Record<Season, number>;
}

export interface GameState {
  v: 1;
  seed: number;
  createdAt: number;
  lastSeenAt: number;
  coins: number;
  xp: number;
  plots: Plot[];
  basket: Record<string, number>;
  upgrades: string[];
  /** achievement id -> unlock timestamp (ms). */
  achievements: Record<string, number>;
  stats: Stats;
  muted: boolean;
}

export interface Modifiers {
  growthMul: number;
  seasonFloor: number;
  weatherFloor: number;
  stormFloor: number;
  nightFactor: number;
  sunBonus: number;
  tendWater: number;
  autoWaterRate: number;
  waterDrainMul: number;
  offlineCapMs: number;
  seedDiscount: number;
  plotDiscount: number;
  sellBonus: number;
  nightSellBonus: number;
  yieldBonus: number;
  beeGrowth: number;
  beeYieldChance: number;
  autoHarvest: boolean;
  autoSell: boolean;
}

export interface GameEvent {
  type: 'ripe' | 'weather' | 'season' | 'achievement' | 'autoHarvest' | 'autoSell';
  text: string;
  coins?: number;
  count?: number;
}

export interface AdvanceReport {
  elapsedMs: number;
  creditedMs: number;
  capped: boolean;
  coins: number;
  crops: number;
  ripened: number;
  events: GameEvent[];
}
