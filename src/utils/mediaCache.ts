export interface CacheStats {
  hits: number;
  misses: number;
  memoryEntries: number;
  memoryBytes: number;
  persistentEntries: number;
  persistentBytes: number;
}

interface LruEntry<T> {
  key: string;
  value: T;
  bytes: number;
  expiresAt: number;
}

export class MemoryLruCache<T> {
  private readonly map = new Map<string, LruEntry<T>>();
  private totalBytes = 0;
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly onEvict?: (key: string, value: T) => void;
  public hits = 0;
  public misses = 0;

  constructor(options: {
    maxBytes?: number;
    maxEntries?: number;
    onEvict?: (key: string, value: T) => void;
  } = {}) {
    this.maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
    this.maxEntries = options.maxEntries ?? 250;
    this.onEvict = options.onEvict;
  }

  get(key: string, now = Date.now()): T | null {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (entry.expiresAt <= now) {
      this.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh LRU order
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: T, options: { bytes?: number; ttlMs?: number; now?: number } = {}): void {
    const now = options.now ?? Date.now();
    const bytes = Math.max(0, options.bytes ?? 1024);
    const ttlMs = options.ttlMs ?? 5 * 60 * 1000;

    if (this.map.has(key)) {
      this.delete(key);
    }

    this.map.set(key, {
      key,
      value,
      bytes,
      expiresAt: now + ttlMs,
    });
    this.totalBytes += bytes;

    while (this.map.size > this.maxEntries || (this.totalBytes > this.maxBytes && this.map.size > 1)) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }
  }

  delete(key: string): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.map.delete(key);
    this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
    this.onEvict?.(key, existing.value);
    return true;
  }

  clear(): void {
    for (const [k, entry] of this.map.entries()) {
      this.onEvict?.(k, entry.value);
    }
    this.map.clear();
    this.totalBytes = 0;
  }

  size(): number {
    return this.map.size;
  }

  bytesUsed(): number {
    return this.totalBytes;
  }
}

interface StoredIdbRecord {
  key: string;
  kind: 'json' | 'blob';
  payload: unknown;
  bytes: number;
  expiresAt: number;
  savedAt: number;
}

const DB_NAME = 'sharex-media-cache-v1';
const STORE_NAME = 'entries';
const MAX_IDB_BYTES = 140 * 1024 * 1024; // 140 MB browser budget

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

class MultiTierMediaCache {
  private readonly jsonMem = new MemoryLruCache<unknown>({ maxBytes: 12 * 1024 * 1024, maxEntries: 200 });
  private readonly blobMem = new MemoryLruCache<{ blob: Blob; objectUrl: string }>({
    maxBytes: 75 * 1024 * 1024,
    maxEntries: 80,
    onEvict: (_k, val) => {
      try {
        URL.revokeObjectURL(val.objectUrl);
      } catch {
        // Ignore revoke errors
      }
    },
  });

  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private persistentEntries = 0;
  private persistentBytes = 0;

  private getDb(): Promise<IDBDatabase | null> {
    if (!this.dbPromise) {
      this.dbPromise = openCacheDb();
    }
    return this.dbPromise;
  }

  async getJson<T>(key: string): Promise<T | null> {
    const l1 = this.jsonMem.get(key);
    if (l1 !== null) return l1 as T;

    const db = await this.getDb();
    if (!db) return null;

    const rec = await this.readRecord(db, key);
    if (!rec || rec.kind !== 'json') return null;
    if (rec.expiresAt <= Date.now()) {
      void this.deleteRecord(db, key);
      return null;
    }

    this.jsonMem.set(key, rec.payload, {
      bytes: rec.bytes,
      ttlMs: Math.max(5_000, rec.expiresAt - Date.now()),
    });
    return rec.payload as T;
  }

  async setJson<T>(key: string, payload: T, ttlMs = 5 * 60 * 1000): Promise<void> {
    const bytes = Math.max(256, JSON.stringify(payload).length * 2);
    this.jsonMem.set(key, payload, { bytes, ttlMs });

    const db = await this.getDb();
    if (!db) return;
    await this.writeRecord(db, {
      key,
      kind: 'json',
      payload,
      bytes,
      expiresAt: Date.now() + ttlMs,
      savedAt: Date.now(),
    });
    void this.refreshPersistentStats();
  }

  async getMediaBlobUrl(key: string): Promise<{ blob: Blob; objectUrl: string } | null> {
    const l1 = this.blobMem.get(key);
    if (l1) return l1;

    const db = await this.getDb();
    if (!db) return null;

    const rec = await this.readRecord(db, key);
    if (!rec || rec.kind !== 'blob' || !(rec.payload instanceof Blob)) return null;
    if (rec.expiresAt <= Date.now()) {
      void this.deleteRecord(db, key);
      return null;
    }

    const objectUrl = URL.createObjectURL(rec.payload);
    const val = { blob: rec.payload, objectUrl };
    this.blobMem.set(key, val, {
      bytes: rec.payload.size,
      ttlMs: Math.max(30_000, rec.expiresAt - Date.now()),
    });
    return val;
  }

  async setMediaBlob(
    key: string,
    blob: Blob,
    ttlMs = 30 * 60 * 1000
  ): Promise<{ blob: Blob; objectUrl: string }> {
    const objectUrl = URL.createObjectURL(blob);
    const val = { blob, objectUrl };
    this.blobMem.set(key, val, { bytes: blob.size, ttlMs });

    // Persist blobs up to 40MB individually into IndexedDB
    if (blob.size <= 40 * 1024 * 1024) {
      const db = await this.getDb();
      if (db) {
        await this.writeRecord(db, {
          key,
          kind: 'blob',
          payload: blob,
          bytes: blob.size,
          expiresAt: Date.now() + ttlMs,
          savedAt: Date.now(),
        });
        void this.prunePersistentBudget(db);
      }
    }
    return val;
  }

  async clearAll(): Promise<void> {
    this.jsonMem.clear();
    this.blobMem.clear();
    const db = await this.getDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }
    this.persistentEntries = 0;
    this.persistentBytes = 0;
  }

  async refreshPersistentStats(): Promise<CacheStats> {
    const db = await this.getDb();
    if (db) {
      const all = await this.listAllRecords(db);
      const now = Date.now();
      let count = 0;
      let bytes = 0;
      for (const rec of all) {
        if (rec.expiresAt > now) {
          count += 1;
          bytes += rec.bytes;
        }
      }
      this.persistentEntries = count;
      this.persistentBytes = bytes;
    }
    return this.getStats();
  }

  getStats(): CacheStats {
    return {
      hits: this.jsonMem.hits + this.blobMem.hits,
      misses: this.jsonMem.misses + this.blobMem.misses,
      memoryEntries: this.jsonMem.size() + this.blobMem.size(),
      memoryBytes: this.jsonMem.bytesUsed() + this.blobMem.bytesUsed(),
      persistentEntries: this.persistentEntries,
      persistentBytes: this.persistentBytes,
    };
  }

  private readRecord(db: IDBDatabase, key: string): Promise<StoredIdbRecord | null> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as StoredIdbRecord) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private writeRecord(db: IDBDatabase, record: StoredIdbRecord): Promise<void> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private deleteRecord(db: IDBDatabase, key: string): Promise<void> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private listAllRecords(db: IDBDatabase): Promise<StoredIdbRecord[]> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredIdbRecord[]) : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  private async prunePersistentBudget(db: IDBDatabase): Promise<void> {
    const all = await this.listAllRecords(db);
    const now = Date.now();
    let total = 0;
    const valid: StoredIdbRecord[] = [];
    for (const rec of all) {
      if (rec.expiresAt <= now) {
        await this.deleteRecord(db, rec.key);
      } else {
        total += rec.bytes;
        valid.push(rec);
      }
    }

    if (total > MAX_IDB_BYTES) {
      valid.sort((a, b) => a.savedAt - b.savedAt);
      for (const rec of valid) {
        if (total <= MAX_IDB_BYTES * 0.8) break;
        await this.deleteRecord(db, rec.key);
        total -= rec.bytes;
      }
    }

    await this.refreshPersistentStats();
  }
}

export const mediaCache = new MultiTierMediaCache();
