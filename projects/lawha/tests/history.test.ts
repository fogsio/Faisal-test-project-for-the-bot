import { describe, expect, it } from 'vitest';
import {
  blobToDataUrl,
  createRecordId,
  dataUrlToBlob,
  HistoryStore,
  IndexedDbBackend,
  LocalStorageBackend,
  MemoryBackend,
  newestFirst,
  openHistoryStore,
  trimRecords,
  type HistoryInput,
  type HistoryRecord,
  type StorageLike,
} from '../src/lib/history';

function input(overrides: Partial<HistoryInput> = {}): HistoryInput {
  return {
    promptAr: 'قطة جميلة',
    promptEn: 'a beautiful cat',
    negativePrompt: '',
    width: 768,
    height: 768,
    requestedWidth: 1024,
    requestedHeight: 1024,
    seed: 42,
    engine: 'auto',
    providerId: 'pollinations',
    mime: 'image/jpeg',
    blob: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: 'image/jpeg' }),
    ...overrides,
  };
}

async function blobBytes(blob: Blob): Promise<number[]> {
  return [...new Uint8Array(await blob.arrayBuffer())];
}

class FakeStorage implements StorageLike {
  readonly map = new Map<string, string>();
  limit: number;

  constructor(limit = Number.POSITIVE_INFINITY) {
    this.limit = limit;
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    if (value.length > this.limit) {
      const error = new Error('QuotaExceededError');
      error.name = 'QuotaExceededError';
      throw error;
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('history helpers', () => {
  it('creates unique ids', () => {
    const a = createRecordId();
    const b = createRecordId();
    expect(a.length).toBeGreaterThan(8);
    expect(a).not.toBe(b);
  });

  it('sorts newest first and trims the oldest', () => {
    const records = [input({ id: 'a', createdAt: 100 }), input({ id: 'b', createdAt: 300 }), input({ id: 'c', createdAt: 200 })] as HistoryRecord[];
    expect(newestFirst(records).map((record) => record.id)).toEqual(['b', 'c', 'a']);
    const { keep, removed } = trimRecords(records, 2);
    expect(keep.map((record) => record.id)).toEqual(['b', 'c']);
    expect(removed.map((record) => record.id)).toEqual(['a']);
  });

  it('converts blobs to data URLs and back', async () => {
    const original = new Blob([new Uint8Array([0, 1, 2, 250, 255])], { type: 'image/png' });
    const dataUrl = await blobToDataUrl(original);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    const back = dataUrlToBlob(dataUrl);
    expect(back.type).toBe('image/png');
    expect(await blobBytes(back)).toEqual([0, 1, 2, 250, 255]);
  });
});

describe('HistoryStore with the memory backend', () => {
  it('adds, lists newest first, deletes and clears', async () => {
    const store = new HistoryStore(new MemoryBackend());
    const first = await store.add(input({ promptEn: 'first' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await store.add(input({ promptEn: 'second' }));

    const list = await store.list();
    expect(list.map((record) => record.promptEn)).toEqual(['second', 'first']);
    expect(list[0].id).toBe(second.id);
    expect(second.seed).toBe(42);
    expect(await blobBytes(list[0].blob)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    await store.remove(first.id);
    expect((await store.list()).map((record) => record.id)).toEqual([second.id]);

    await store.clear();
    expect(await store.list()).toEqual([]);
  });

  it('keeps the data after a reload (a new store on the same backend)', async () => {
    const backend = new MemoryBackend();
    const store = new HistoryStore(backend);
    const saved = await store.add(input({ promptEn: 'survives reload', seed: 7 }));

    const reloaded = new HistoryStore(backend);
    const list = await reloaded.list();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(saved.id);
    expect(list[0].promptEn).toBe('survives reload');
    expect(list[0].seed).toBe(7);
  });

  it('drops records past the maximum from the backend too', async () => {
    const backend = new MemoryBackend();
    const store = new HistoryStore(backend, 2);
    const first = await store.add(input({ promptEn: 'one' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await store.add(input({ promptEn: 'two' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const third = await store.add(input({ promptEn: 'three' }));

    expect((await store.list()).map((record) => record.id)).toEqual([third.id, second.id]);
    expect(newestFirst(await backend.getAll()).map((record) => record.id)).toEqual([third.id, second.id]);
    expect((await backend.getAll()).some((record) => record.id === first.id)).toBe(false);
  });
});

describe('LocalStorageBackend (fallback when IndexedDB is unavailable)', () => {
  it('stores records as data URLs and reads them back after a reload', async () => {
    const storage = new FakeStorage();
    const backend = new LocalStorageBackend(storage);
    const store = new HistoryStore(backend);
    const saved = await store.add(input({ promptEn: 'fallback record', seed: 99 }));

    const reloaded = new HistoryStore(new LocalStorageBackend(storage));
    const list = await reloaded.list();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(saved.id);
    expect(list[0].promptEn).toBe('fallback record');
    expect(list[0].seed).toBe(99);
    expect(list[0].mime).toBe('image/jpeg');
    expect(await blobBytes(list[0].blob)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('deletes one record and clears all records', async () => {
    const storage = new FakeStorage();
    const store = new HistoryStore(new LocalStorageBackend(storage));
    const a = await store.add(input({ promptEn: 'a' }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const b = await store.add(input({ promptEn: 'b' }));

    await store.remove(a.id);
    expect((await store.list()).map((record) => record.id)).toEqual([b.id]);

    await store.clear();
    expect(await store.list()).toEqual([]);
    expect(storage.getItem('lawha.history.v1')).toBeNull();
  });

  it('keeps only the newest records that fit the size limit', async () => {
    const storage = new FakeStorage(1900);
    const store = new HistoryStore(new LocalStorageBackend(storage, 'lawha.history.v1', 12));
    for (let i = 0; i < 5; i += 1) {
      await store.add(input({ promptEn: `image number ${i}`, blob: new Blob([new Uint8Array(600).fill(i)], { type: 'image/jpeg' }) }));
      await new Promise((resolve) => setTimeout(resolve, 3));
    }
    const list = await store.list();
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.length).toBeLessThan(5);
    expect(list[0].promptEn).toBe('image number 4');
    // Every stored record still decodes.
    for (const record of list) expect(record.blob.size).toBe(600);
  });

  it('throws when even the newest record is too big to store', async () => {
    const storage = new FakeStorage(50);
    const store = new HistoryStore(new LocalStorageBackend(storage));
    await expect(store.add(input())).rejects.toThrow();
  });

  it('ignores corrupted storage content', async () => {
    const storage = new FakeStorage();
    storage.map.set('lawha.history.v1', '{not json');
    const backend = new LocalStorageBackend(storage);
    expect(await backend.getAll()).toEqual([]);
  });
});

describe('openHistoryStore without a browser database', () => {
  it('falls back to memory in Node and still works', async () => {
    expect(typeof indexedDB).toBe('undefined');
    expect(typeof localStorage).toBe('undefined');
    const store = await openHistoryStore();
    expect(store).toBeInstanceOf(HistoryStore);
    const saved = await store.add(input({ promptEn: 'memory only' }));
    expect((await store.list()).map((record) => record.id)).toEqual([saved.id]);
  });

  it('IndexedDbBackend.open rejects cleanly when IndexedDB is missing', async () => {
    await expect(IndexedDbBackend.open()).rejects.toThrow(/IndexedDB/);
  });
});
