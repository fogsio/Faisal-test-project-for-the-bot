import { describe, expect, it } from 'vitest';
import { PLOT_COUNT, START_COINS, START_PLOTS } from '../src/rules/content';
import { advance, buyPlot, buyUpgrade, harvest, plant, sellAll } from '../src/rules/engine';
import {
  SAVE_KEY,
  clearSave,
  exportSave,
  importSave,
  loadSave,
  parseSave,
  serializeSave,
  writeSave,
  type SaveStorage,
} from '../src/rules/save';
import { T0, fresh, grant, sec } from './helpers';

class MemoryStorage implements SaveStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function playedState() {
  const state = grant(fresh(T0, 2024), 'sprinkler', 'well');
  state.xp = 500;
  plant(state, 0, 'tomato', T0);
  plant(state, 1, 'mint', T0);
  advance(state, T0 + sec(6 * 60));
  harvest(state, 1, T0 + sec(6 * 60));
  plant(state, 2, 'wheat', T0 + sec(6 * 60));
  state.coins += 500;
  buyUpgrade(state, 'compostBin', T0 + sec(6 * 60));
  buyPlot(state, T0 + sec(6 * 60));
  sellAll(state, T0 + sec(6 * 60));
  return state;
}

describe('save round trip', () => {
  it('serializes and parses a played game without losing anything', () => {
    const state = playedState();
    const text = serializeSave(state);
    const res = parseSave(text, T0 + sec(7 * 60));
    expect(res.error).toBeNull();
    expect(res.loaded).toBe(true);
    expect(res.state).toEqual(state);
    expect(res.state.upgrades).toEqual(['sprinkler', 'well', 'compostBin']);
    expect(res.state.plots[6].unlocked).toBe(true);
    expect(res.state.plots[7].unlocked).toBe(false);
    expect(res.state.plots[2].plant?.speciesId).toBe('wheat');
  });

  it('export and import use readable text', () => {
    const state = playedState();
    const text = exportSave(state);
    expect(text.startsWith('{')).toBe(true);
    expect(JSON.parse(text).v).toBe(1);
    const res = importSave(text, T0 + sec(600));
    expect(res.loaded).toBe(true);
    expect(res.state.coins).toBe(state.coins);
    expect(importSave('hello world', T0)).toMatchObject({ error: 'corrupt', loaded: false });
    expect(importSave('   ', T0)).toMatchObject({ error: 'corrupt', loaded: false });
  });
});

describe('corrupted and hostile saves', () => {
  const bad = [
    '',
    'not json at all',
    '{"v":1,"coins":',
    '[]',
    'null',
    '42',
    '"text"',
    '{}',
    '{"coins":100}',
    '{"v":"1","coins":100}',
  ];

  it('never throws and gives a fresh playable game', () => {
    for (const text of bad) {
      const res = parseSave(text, T0);
      expect(res.loaded).toBe(false);
      expect(res.error).toBe('corrupt');
      expect(res.state.coins).toBe(START_COINS);
      expect(res.state.plots).toHaveLength(PLOT_COUNT);
      expect(res.state.plots.filter((p) => p.unlocked)).toHaveLength(START_PLOTS);
      expect(res.state.upgrades).toEqual([]);
      // The fresh game still works.
      expect(plant(res.state, 0, 'mint', T0).ok).toBe(true);
    }
  });

  it('reports unknown future versions separately', () => {
    const res = parseSave('{"v":2,"coins":999}', T0);
    expect(res.loaded).toBe(false);
    expect(res.error).toBe('version');
    expect(res.state.coins).toBe(START_COINS);
  });

  it('repairs every bad field in a tampered save', () => {
    const tampered = {
      v: 1,
      seed: 'abc',
      createdAt: 'yesterday',
      lastSeenAt: null,
      coins: 'lots',
      xp: -500,
      plots: [
        { unlocked: 'yes', plant: { speciesId: 'mint', progress: 'fast', water: 900, harvests: 99, plantedAt: 'x' } },
        { unlocked: true, plant: { speciesId: 'banana', progress: 10, water: 50, harvests: 0 } },
        null,
        'garbage',
        null,
        {},
        { unlocked: true, plant: { speciesId: 'wheat', progress: -999, water: -20, harvests: -3 } },
        { unlocked: false, plant: { speciesId: 'mint', progress: 1000, water: 50, harvests: 0 } },
      ],
      basket: { mint: -4, tomato: 'many', wheat: 2.9, banana: 10, olive: 1e99 },
      upgrades: ['compostBin', 'compostBin', 'teleporter', 7, null],
      achievements: { firstSeed: 'today', fakeOne: 123, firstHarvest: 555 },
      stats: { planted: 'ten', harvested: -3, weatherSeen: { rain: 'a lot', sun: 2 }, seasonsSeen: null, harvestedBySpecies: { mint: 3, banana: 9 } },
      muted: 'yes',
    };
    const res = parseSave(JSON.stringify(tampered), T0);
    const s = res.state;
    expect(res.loaded).toBe(true);
    expect(res.error).toBeNull();

    expect(s.coins).toBe(START_COINS);
    expect(s.xp).toBe(0);
    expect(s.seed).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(s.lastSeenAt)).toBe(true);
    expect(s.muted).toBe(false);

    // First six plots are always unlocked; locked plots lose their plants.
    expect(s.plots).toHaveLength(PLOT_COUNT);
    for (let i = 0; i < START_PLOTS; i += 1) expect(s.plots[i].unlocked).toBe(true);
    // Plot 0 had a mint with wild numbers: repaired.
    expect(s.plots[0].plant).toMatchObject({ speciesId: 'mint', progress: 0, water: 100, harvests: 0 });
    expect(s.plots[0].plant!.plantedAt).toBe(T0);
    // Plot 1 unknown species -> emptied.
    expect(s.plots[1].plant).toBeNull();
    // Plot 2 had no usable plant.
    expect(s.plots[2].plant).toBeNull();
    // Plot 7 was locked -> plant dropped and it stays locked.
    expect(s.plots[7].unlocked).toBe(false);
    expect(s.plots[7].plant).toBeNull();
    // Plot 6: wheat with negative progress/water/harvests -> clamped.
    expect(s.plots[6].unlocked).toBe(true);
    expect(s.plots[6].plant).toMatchObject({ speciesId: 'wheat', progress: 0, water: 0, harvests: 0 });

    expect(s.basket).toEqual({ wheat: 2, olive: 1_000_000 });
    expect(s.upgrades).toEqual(['compostBin']);
    expect(s.achievements).toEqual({ firstHarvest: 555 });
    expect(s.stats.planted).toBe(0);
    expect(s.stats.harvested).toBe(0);
    expect(s.stats.weatherSeen).toEqual({ clear: 0, sun: 2, rain: 0, storm: 0, mist: 0 });
    expect(s.stats.seasonsSeen).toEqual({ spring: 0, summer: 0, autumn: 0, winter: 0 });
    expect(s.stats.harvestedBySpecies).toEqual({ mint: 3 });

    // And the repaired game keeps running.
    advance(s, T0 + sec(30));
    expect(Number.isFinite(s.coins)).toBe(true);
  });

  it('accepts a minimal old save and fills defaults', () => {
    const res = parseSave(JSON.stringify({ v: 1, coins: 123 }), T0);
    expect(res.loaded).toBe(true);
    const s = res.state;
    expect(s.coins).toBe(123);
    expect(s.xp).toBe(0);
    expect(s.plots.filter((p) => p.unlocked)).toHaveLength(START_PLOTS);
    expect(s.stats.weatherSeen.clear).toBe(0);
    expect(s.lastSeenAt).toBe(T0);
    expect(s.createdAt).toBe(T0);
  });

  it('ignores extra plots and missing arrays', () => {
    const plots = Array.from({ length: 40 }, () => ({ unlocked: true, plant: null }));
    const res = parseSave(JSON.stringify({ v: 1, coins: 10, plots, basket: null, upgrades: null, achievements: null }), T0);
    expect(res.state.plots).toHaveLength(PLOT_COUNT);
    expect(res.state.basket).toEqual({});
    expect(res.state.upgrades).toEqual([]);
    expect(res.state.achievements).toEqual({});
  });
});

describe('localStorage helpers', () => {
  it('loads an empty storage as a new game and saves/loads a played one', () => {
    const storage = new MemoryStorage();
    const empty = loadSave(storage, T0);
    expect(empty.loaded).toBe(false);
    expect(empty.error).toBeNull();
    expect(empty.state.coins).toBe(START_COINS);

    const state = playedState();
    expect(writeSave(storage, state)).toBe(true);
    expect(storage.getItem(SAVE_KEY)).toBe(serializeSave(state));
    const loaded = loadSave(storage, T0 + sec(10));
    expect(loaded.loaded).toBe(true);
    expect(loaded.state).toEqual(state);
  });

  it('survives corrupted storage and broken storage objects', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, '{"v":1,"coins":');
    const res = loadSave(storage, T0);
    expect(res.error).toBe('corrupt');
    expect(res.loaded).toBe(false);
    expect(res.state.coins).toBe(START_COINS);

    const broken: SaveStorage = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota');
      },
    };
    expect(loadSave(broken, T0).loaded).toBe(false);
    expect(writeSave(broken, fresh(T0))).toBe(false);
    expect(loadSave(null, T0).loaded).toBe(false);
    expect(writeSave(undefined, fresh(T0))).toBe(false);
    expect(() => clearSave(broken)).not.toThrow();
    clearSave(storage);
    expect(loadSave(storage, T0).loaded).toBe(false);
  });
});
