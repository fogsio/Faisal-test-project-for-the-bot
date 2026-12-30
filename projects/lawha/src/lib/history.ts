import type { Engine, ProviderId } from './types';

export const MAX_HISTORY = 60;
export const LOCAL_STORAGE_KEY = 'lawha.history.v1';
/** localStorage holds data URLs, so keep only a few images there. */
export const LOCAL_STORAGE_LIMIT = 12;

export interface HistoryRecord {
  id: string;
  /** What the user typed in the Arabic box. */
  promptAr: string;
  /** The exact English prompt that was sent. */
  promptEn: string;
  negativePrompt: string;
  /** Real size of the stored image. */
  width: number;
  height: number;
  requestedWidth: number;
  requestedHeight: number;
  seed: number;
  engine: Engine;
  providerId: ProviderId;
  createdAt: number;
  mime: string;
  blob: Blob;
}

export type HistoryInput = Omit<HistoryRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: number };

/** Creates a record id (crypto.randomUUID when available). */
export function createRecordId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeRecord(input: HistoryInput, options: { id: string; now: number }): HistoryRecord {
  return {
    ...input,
    id: input.id ?? options.id,
    createdAt: input.createdAt ?? options.now,
  };
}

/** Newest first. */
export function newestFirst(records: HistoryRecord[]): HistoryRecord[] {
  return [...records].sort((a, b) => b.createdAt - a.createdAt);
}

/** Keeps the newest `max` records. */
export function trimRecords(records: HistoryRecord[], max: number = MAX_HISTORY): { keep: HistoryRecord[]; removed: HistoryRecord[] } {
  const sorted = newestFirst(records);
  return { keep: sorted.slice(0, max), removed: sorted.slice(max) };
}

export interface HistoryBackend {
  getAll(): Promise<HistoryRecord[]>;
  put(record: HistoryRecord): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

/** In-memory backend (used in tests and as a last-resort fallback). */
export class MemoryBackend implements HistoryBackend {
  private readonly records = new Map<string, HistoryRecord>();

  async getAll(): Promise<HistoryRecord[]> {
    return [...this.records.values()];
  }

  async put(record: HistoryRecord): Promise<void> {
    this.records.set(record.id, record);
  }

  async remove(id: string): Promise<void> {
    this.records.delete(id);
  }

  async clear(): Promise<void> {
    this.records.clear();
  }
}

/** IndexedDB backend: stores the Blob directly. */
export class IndexedDbBackend implements HistoryBackend {
  private readonly db: IDBDatabase;
  private readonly storeName: string;

  constructor(db: IDBDatabase, storeName = 'images') {
    this.db = db;
    this.storeName = storeName;
  }

  static open(dbName = 'lawha', storeName = 'images'): Promise<IndexedDbBackend> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not available'));
        return;
      }
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(new IndexedDbBackend(request.result, storeName));
      request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
  }

  private run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      let request: IDBRequest<T>;
      let transaction: IDBTransaction;
      try {
        transaction = this.db.transaction(this.storeName, mode);
        request = action(transaction.objectStore(this.storeName));
      } catch (error) {
        reject(error);
        return;
      }
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  async getAll(): Promise<HistoryRecord[]> {
    const all = await this.run<HistoryRecord[]>('readonly', (store) => store.getAll() as IDBRequest<HistoryRecord[]>);
    return Array.isArray(all) ? all : [];
  }

  async put(record: HistoryRecord): Promise<void> {
    await this.run('readwrite', (store) => store.put(record));
  }

  async remove(id: string): Promise<void> {
    await this.run('readwrite', (store) => store.delete(id));
  }

  async clear(): Promise<void> {
    await this.run('readwrite', (store) => store.clear());
  }
}

// ---------------------------------------------------------------------------
// localStorage fallback: images are kept as data URLs
// ---------------------------------------------------------------------------

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return new Blob([]);
  const mime = match[1] || 'application/octet-stream';
  if (!match[2]) return new Blob([decodeURIComponent(match[3])], { type: mime });
  const binary = atob(match[3]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

interface StoredRecord extends Omit<HistoryRecord, 'blob'> {
  dataUrl: string;
}

export class LocalStorageBackend implements HistoryBackend {
  private readonly storage: StorageLike;
  private readonly key: string;
  private readonly limit: number;

  constructor(storage: StorageLike, key: string = LOCAL_STORAGE_KEY, limit: number = LOCAL_STORAGE_LIMIT) {
    this.storage = storage;
    this.key = key;
    this.limit = limit;
  }

  private readStored(): StoredRecord[] {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is StoredRecord =>
          Boolean(item) && typeof item === 'object' && typeof (item as StoredRecord).id === 'string' && typeof (item as StoredRecord).dataUrl === 'string',
      );
    } catch {
      return [];
    }
  }

  private writeStored(list: StoredRecord[]): void {
    this.storage.setItem(this.key, JSON.stringify(list));
  }

  private static toRecord(stored: StoredRecord): HistoryRecord {
    const { dataUrl, ...rest } = stored;
    return { ...rest, blob: dataUrlToBlob(dataUrl) };
  }

  async getAll(): Promise<HistoryRecord[]> {
    return this.readStored().map((item) => LocalStorageBackend.toRecord(item));
  }

  async put(record: HistoryRecord): Promise<void> {
    const dataUrl = await blobToDataUrl(record.blob);
    const { blob: _blob, ...rest } = record;
    const stored: StoredRecord = { ...rest, dataUrl };
    const list = this.readStored().filter((item) => item.id !== record.id);
    list.push(stored);
    const sorted = list.sort((a, b) => b.createdAt - a.createdAt).slice(0, this.limit);

    // Drop the oldest records until the data fits (or nothing is left to drop).
    while (sorted.length > 0) {
      try {
        this.writeStored(sorted);
        return;
      } catch (error) {
        if (sorted.length === 1) throw error;
        sorted.pop();
      }
    }
    throw new Error('localStorage is not available');
  }

  async remove(id: string): Promise<void> {
    this.writeStored(this.readStored().filter((item) => item.id !== id));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(this.key);
  }
}

// ---------------------------------------------------------------------------
// Store used by the app
// ---------------------------------------------------------------------------

export class HistoryStore {
  private readonly backend: HistoryBackend;
  private readonly max: number;

  constructor(backend: HistoryBackend, max: number = MAX_HISTORY) {
    this.backend = backend;
    this.max = max;
  }

  /** All records, newest first. */
  async list(): Promise<HistoryRecord[]> {
    return newestFirst(await this.backend.getAll());
  }

  async add(input: HistoryInput): Promise<HistoryRecord> {
    const record = makeRecord(input, { id: createRecordId(), now: Date.now() });
    await this.backend.put(record);
    const { removed } = trimRecords(await this.backend.getAll(), this.max);
    for (const old of removed) await this.backend.remove(old.id);
    return record;
  }

  async remove(id: string): Promise<void> {
    await this.backend.remove(id);
  }

  async clear(): Promise<void> {
    await this.backend.clear();
  }
}

/**
 * Opens the history: IndexedDB first, localStorage when IndexedDB is missing
 * or fails, and memory as a last resort (so the app still works).
 */
export async function openHistoryStore(): Promise<HistoryStore> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const backend = await IndexedDbBackend.open();
      await backend.getAll();
      return new HistoryStore(backend);
    } catch {
      // fall through to localStorage
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const backend = new LocalStorageBackend(localStorage);
      await backend.getAll();
      return new HistoryStore(backend);
    }
  } catch {
    // fall through to memory
  }
  return new HistoryStore(new MemoryBackend());
}
