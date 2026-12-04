export type CloudSyncMode = 'live' | 'economy';

export type OfflineMutationAction =
  | 'upsert'
  | 'delete'
  | 'batch_invoice'
  | 'batch_delete_invoice'
  | 'batch_purchase'
  | 'batch_transfer'
  | 'batch_delete_transfer'
  | 'batch_consignment'
  | 'batch_stock_transfer'
  | 'batch_multi_doc'
  | 'seed_shop';

export interface OfflineSyncMutation {
  opKey: string;
  shopId: string;
  collection: string;
  docId: string;
  action: OfflineMutationAction;
  payload?: any;
  extraPayload?: any;
  updatedAt: string;
  retryCount: number;
  lastError?: string;
  ownerShopId?: string;
}

export interface OfflineSyncSnapshot {
  pendingCount: number;
  isFlushing: boolean;
  syncMode: CloudSyncMode;
  lastSyncedAt: string | null;
}

const IDB_NAME = 'bulbul_pos_offline_db_v1';
const IDB_VERSION = 1;
const STORE_DATASETS = 'datasets';
const STORE_OUTBOX = 'outbox';
const STORE_META = 'meta';

const SYNC_MODE_LS_KEY = 'bulbul_cloud_sync_mode_v1';
const OUTBOX_FALLBACK_LS_KEY = 'bulbul_offline_outbox_fallback_v1';
const LAST_CLOUD_PULL_LS_KEY = 'bulbul_last_cloud_pull_v1';
const LAST_CLOUD_PULL_SHOP_PREFIX = 'bulbul_last_cloud_pull_shop_v1_';
const DEVICE_ID_LS_KEY = 'bulbul_device_id_v1';

let _dbPromise: Promise<IDBDatabase | null> | null = null;
const _outboxCache = new Map<string, OfflineSyncMutation>();
const _inFlightCache = new Map<
  string,
  {
    shopId: string;
    collection: string;
    docId: string;
    action?: string;
    payload?: any;
    extraPayload?: any;
  }
>();
const _recentLocalMutations = new Map<
  string,
  {
    shopId: string;
    collection: string;
    docId: string;
    action?: string;
    payload?: any;
    extraPayload?: any;
    expiresAt: number;
  }
>();
let _outboxHydrated = false;
let _isFlushingOutbox = false;
let _lastSyncedIso: string | null = null;
let _cachedDeviceId: string | null = null;
const _listeners = new Set<(snap: OfflineSyncSnapshot) => void>();

export function beginInFlightMutation(
  opKey: string,
  meta: {
    shopId: string;
    collection: string;
    docId: string;
    action?: string;
    payload?: any;
    extraPayload?: any;
  }
): void {
  _inFlightCache.set(opKey, meta);
}

export function endInFlightMutation(opKey: string): void {
  _inFlightCache.delete(opKey);
}

export function markRecentLocalMutation(
  shopId: string,
  collection: string,
  docId: string,
  extraPayload?: any,
  ttlMs = 30000,
  action?: string,
  payload?: any
): void {
  if (!shopId || !collection || !docId) return;
  const opKey = `${shopId}::${collection}::${docId}`;
  _recentLocalMutations.set(opKey, {
    shopId,
    collection,
    docId,
    action,
    payload,
    extraPayload,
    expiresAt: Date.now() + ttlMs,
  });
}

export function clearRecentLocalMutation(
  shopId: string,
  collection: string,
  docId: string
): void {
  if (!shopId || !collection || !docId) return;
  const opKey = `${shopId}::${collection}::${docId}`;
  _recentLocalMutations.delete(opKey);
}

export function getDeviceId(): string {
  if (_cachedDeviceId) return _cachedDeviceId;
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(DEVICE_ID_LS_KEY);
      if (existing && existing.trim()) {
        _cachedDeviceId = existing.trim();
        return _cachedDeviceId;
      }
    }
  } catch {
    // ignore
  }
  const generated = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  _cachedDeviceId = generated;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEVICE_ID_LS_KEY, generated);
    }
  } catch {
    // ignore
  }
  return generated;
}

export function isOutboxHydrated(): boolean {
  return _outboxHydrated;
}

// Synchronously seed in-memory outbox cache from localStorage fallback on module load
(function loadOutboxFallbackSync() {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(OUTBOX_FALLBACK_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (entry && entry.opKey) {
            _outboxCache.set(entry.opKey, entry);
          }
        }
      }
    }
    const lastPull = localStorage.getItem(LAST_CLOUD_PULL_LS_KEY);
    if (lastPull) _lastSyncedIso = lastPull;
  } catch {
    // ignore storage errors
  }
})();

export function getCloudSyncMode(): CloudSyncMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(SYNC_MODE_LS_KEY);
      if (saved === 'economy' || saved === 'live') return saved;
    }
  } catch {
    // ignore
  }
  return 'live';
}

export function setCloudSyncMode(mode: CloudSyncMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_MODE_LS_KEY, mode);
    }
  } catch {
    // ignore
  }
  void idbPutMeta('syncMode', mode);
  notifyListeners();
}

export function getLastCloudSyncForShop(shopId?: string): string | null {
  try {
    if (typeof localStorage !== 'undefined' && shopId) {
      const shopPull = localStorage.getItem(`${LAST_CLOUD_PULL_SHOP_PREFIX}${shopId}`);
      if (shopPull) return shopPull;
      if (shopId === 'bulbul_main') {
        return localStorage.getItem(LAST_CLOUD_PULL_LS_KEY) || _lastSyncedIso;
      }
      return null;
    }
  } catch {
    // ignore
  }
  return _lastSyncedIso;
}

export function isOutboxEntryForShop(
  entry: OfflineSyncMutation,
  shopId?: string | null
): boolean {
  const target = (shopId || '').trim();
  if (!target) return true;
  if (entry.shopId !== '__global__') {
    return entry.shopId === target;
  }
  if (entry.ownerShopId && entry.ownerShopId !== target) {
    return false;
  }
  if (entry.collection === 'shopTenants') {
    return entry.docId === target;
  }
  if (entry.collection === 'appUsers') {
    return !entry.payload?.shopId || entry.payload.shopId === target;
  }
  return true;
}

export function getOutboxForShop(shopId?: string | null): OfflineSyncMutation[] {
  const target = (shopId || '').trim();
  const entries = Array.from(_outboxCache.values());
  const filtered = target ? entries.filter((e) => isOutboxEntryForShop(e, target)) : entries;
  return filtered.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

export function getOfflineSnapshot(shopId?: string): OfflineSyncSnapshot {
  const scopedCount = shopId ? getOutboxForShop(shopId).length : _outboxCache.size;
  return {
    pendingCount: scopedCount,
    isFlushing: _isFlushingOutbox,
    syncMode: getCloudSyncMode(),
    lastSyncedAt: shopId ? getLastCloudSyncForShop(shopId) : _lastSyncedIso,
  };
}

export function setFlushingState(flushing: boolean): void {
  if (_isFlushingOutbox === flushing) return;
  _isFlushingOutbox = flushing;
  notifyListeners();
}

export function markCloudSyncTimestamp(
  iso: string = new Date().toISOString(),
  shopId?: string
): void {
  _lastSyncedIso = iso;
  try {
    if (typeof localStorage !== 'undefined') {
      if (shopId && shopId !== '__global__') {
        localStorage.setItem(`${LAST_CLOUD_PULL_SHOP_PREFIX}${shopId}`, iso);
        if (shopId === 'bulbul_main') {
          localStorage.setItem(LAST_CLOUD_PULL_LS_KEY, iso);
        }
      } else {
        localStorage.setItem(LAST_CLOUD_PULL_LS_KEY, iso);
      }
    }
  } catch {
    // ignore
  }
  notifyListeners();
}

export function subscribeOfflineSnapshot(
  cb: (snap: OfflineSyncSnapshot) => void
): () => void {
  _listeners.add(cb);
  cb(getOfflineSnapshot());
  return () => {
    _listeners.delete(cb);
  };
}

function notifyListeners(): void {
  const snap = getOfflineSnapshot();
  _listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // ignore subscriber errors
    }
  });
}

function persistOutboxFallback(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const list = Array.from(_outboxCache.values());
    if (list.length === 0) {
      localStorage.removeItem(OUTBOX_FALLBACK_LS_KEY);
    } else {
      localStorage.setItem(OUTBOX_FALLBACK_LS_KEY, JSON.stringify(list));
    }
  } catch {
    // If localStorage is full (e.g., large offline images), IndexedDB still keeps the full outbox!
  }
}

export function openOfflineDb(): Promise<IDBDatabase | null> {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DATASETS)) {
          db.createObjectStore(STORE_DATASETS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: 'opKey' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('[OfflineDB] Failed to open IndexedDB:', req.error);
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch (err) {
      console.warn('[OfflineDB] IndexedDB unavailable:', err);
      resolve(null);
    }
  });
  return _dbPromise;
}

export async function idbPutDataset(key: string, value: any): Promise<void> {
  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_DATASETS, 'readwrite');
      tx.objectStore(STORE_DATASETS).put({
        key,
        value,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

export async function idbGetDataset<T = any>(key: string): Promise<T | null> {
  try {
    const db = await openOfflineDb();
    if (!db) return null;
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE_DATASETS, 'readonly');
      const req = tx.objectStore(STORE_DATASETS).get(key);
      req.onsuccess = () => {
        const row = req.result;
        resolve(row && row.value !== undefined ? (row.value as T) : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function idbDeleteDataset(key: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_DATASETS, 'readwrite');
      tx.objectStore(STORE_DATASETS).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

const matchesShopNamespace = (entry: Partial<OfflineSyncMutation> | null | undefined, cleanId: string): boolean => {
  if (!entry) return false;
  if (entry.shopId === cleanId || entry.ownerShopId === cleanId) return true;
  if (entry.shopId === '__global__' && entry.collection === 'shopTenants' && entry.docId === cleanId) {
    return true;
  }
  if (entry.collection === 'appUsers' && entry.payload?.shopId === cleanId) {
    return true;
  }
  return false;
};

export async function purgeOutboxEntriesMatching(
  predicate: (entry: OfflineSyncMutation) => boolean
): Promise<number> {
  const doomedOpKeys: string[] = [];
  _outboxCache.forEach((entry, opKey) => {
    if (predicate(entry)) {
      _outboxCache.delete(opKey);
      doomedOpKeys.push(opKey);
    }
  });
  if (doomedOpKeys.length > 0) {
    persistOutboxFallback();
    notifyListeners();
  }
  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_OUTBOX, 'readwrite');
        const outboxStore = tx.objectStore(STORE_OUTBOX);
        const req = outboxStore.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          for (const row of rows) {
            if (row && (doomedOpKeys.includes(row.opKey) || predicate(row))) {
              outboxStore.delete(row.opKey);
            }
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    }
  } catch {
    // non-fatal
  }
  return doomedOpKeys.length;
}

export async function idbPurgeShopNamespace(shopId: string): Promise<void> {
  const cleanId = (shopId || '').trim();
  if (!cleanId || cleanId === 'bulbul_main') return; // Never purge primary Shop 1

  const prefix = `shop_${cleanId}__`;

  // Remove queued outbox entries belonging to this deleted shop (including __global__ ownerShopId / tenant / user refs)
  let outboxRemoved = false;
  const doomedOpKeys: string[] = [];
  _outboxCache.forEach((entry, opKey) => {
    if (matchesShopNamespace(entry, cleanId)) {
      _outboxCache.delete(opKey);
      doomedOpKeys.push(opKey);
      outboxRemoved = true;
    }
  });
  if (outboxRemoved) {
    persistOutboxFallback();
    notifyListeners();
  }

  try {
    const db = await openOfflineDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_DATASETS, STORE_OUTBOX], 'readwrite');
      const datasetStore = tx.objectStore(STORE_DATASETS);
      const outboxStore = tx.objectStore(STORE_OUTBOX);

      const dsReq = datasetStore.getAllKeys();
      dsReq.onsuccess = () => {
        const keys = Array.isArray(dsReq.result) ? dsReq.result : [];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith(prefix)) {
            datasetStore.delete(k);
          }
        }
      };

      const obReq = outboxStore.getAll();
      obReq.onsuccess = () => {
        const rows = Array.isArray(obReq.result) ? obReq.result : [];
        for (const row of rows) {
          if (row && (matchesShopNamespace(row, cleanId) || doomedOpKeys.includes(row.opKey))) {
            outboxStore.delete(row.opKey);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

async function idbPutMeta(key: string, value: any): Promise<void> {
  try {
    const db = await openOfflineDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

export async function hydrateOutboxFromIndexedDb(): Promise<OfflineSyncMutation[]> {
  if (_outboxHydrated) {
    return Array.from(_outboxCache.values()).sort((a, b) =>
      a.updatedAt.localeCompare(b.updatedAt)
    );
  }
  try {
    const db = await openOfflineDb();
    if (db) {
      const rows = await new Promise<OfflineSyncMutation[]>((resolve) => {
        const tx = db.transaction(STORE_OUTBOX, 'readonly');
        const req = tx.objectStore(STORE_OUTBOX).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });
      for (const row of rows) {
        if (row && row.opKey) {
          const existing = _outboxCache.get(row.opKey);
          if (!existing || row.updatedAt >= existing.updatedAt) {
            _outboxCache.set(row.opKey, row);
          }
        }
      }
      persistOutboxFallback();
    }
  } catch {
    // ignore
  }
  _outboxHydrated = true;
  notifyListeners();
  return Array.from(_outboxCache.values()).sort((a, b) =>
    a.updatedAt.localeCompare(b.updatedAt)
  );
}

export async function enqueueOfflineMutation(
  entry: Omit<OfflineSyncMutation, 'opKey' | 'updatedAt' | 'retryCount'> & {
    updatedAt?: string;
    retryCount?: number;
  }
): Promise<OfflineSyncMutation> {
  const opKey = `${entry.shopId}::${entry.collection}::${entry.docId}`;
  const full: OfflineSyncMutation = {
    ...entry,
    opKey,
    updatedAt: entry.updatedAt || new Date().toISOString(),
    retryCount: entry.retryCount ?? 0,
  };
  _outboxCache.set(opKey, full);
  persistOutboxFallback();
  notifyListeners();

  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_OUTBOX, 'readwrite');
        tx.objectStore(STORE_OUTBOX).put(full);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // fallback already saved
  }
  return full;
}

export async function removeOfflineMutation(opKey: string): Promise<void> {
  if (!_outboxCache.has(opKey)) {
    try {
      const db = await openOfflineDb();
      if (db) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_OUTBOX, 'readwrite');
          tx.objectStore(STORE_OUTBOX).delete(opKey);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } catch {
      // ignore
    }
    return;
  }

  _outboxCache.delete(opKey);
  persistOutboxFallback();
  notifyListeners();

  try {
    const db = await openOfflineDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_OUTBOX, 'readwrite');
        tx.objectStore(STORE_OUTBOX).delete(opKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // ignore
  }
}

export function getQueuedOutboxMutations(): OfflineSyncMutation[] {
  return Array.from(_outboxCache.values()).sort((a, b) =>
    a.updatedAt.localeCompare(b.updatedAt)
  );
}

/**
 * Returns all document IDs currently pending in the offline outbox for a given shop & collection
 * so real-time remote snapshots never drop or overwrite unsynced offline edits.
 */
export function getPendingOutboxIdsFor(shopId: string, collectionName: string): Set<string> {
  const ids = new Set<string>();
  const collectFromEntry = (entry: {
    shopId: string;
    collection: string;
    docId: string;
    action?: string;
    payload?: any;
    extraPayload?: any;
  }) => {
    if (entry.shopId === shopId && entry.collection === collectionName && entry.docId) {
      ids.add(entry.docId);
    }
    // Protect all target documents inside queued/in-flight batch_multi_doc operations (e.g. PDC clearance, settlement)
    if (
      entry.shopId === shopId &&
      entry.action === 'batch_multi_doc' &&
      Array.isArray(entry.payload)
    ) {
      for (const op of entry.payload) {
        if (op && op.collection === collectionName && op.docId) {
          ids.add(String(op.docId));
        }
      }
    }
    // Also protect inventory items touched inside queued/in-flight invoice/purchase/consignment batches
    if (
      collectionName === 'inventory' &&
      entry.shopId === shopId &&
      Array.isArray(entry.extraPayload)
    ) {
      for (const inv of entry.extraPayload) {
        if (inv && inv.id) ids.add(inv.id);
      }
    }
    // Protect balance pools touched inside queued/in-flight transfer batches
    if (
      collectionName === 'balancePools' &&
      entry.shopId === shopId &&
      entry.extraPayload &&
      typeof entry.extraPayload === 'object' &&
      'localRechargeBalance' in entry.extraPayload
    ) {
      ids.add('main_pools');
    }
  };
  _outboxCache.forEach(collectFromEntry);
  _inFlightCache.forEach(collectFromEntry);
  const now = Date.now();
  _recentLocalMutations.forEach((entry, key) => {
    if (entry.expiresAt <= now) {
      _recentLocalMutations.delete(key);
      return;
    }
    collectFromEntry(entry);
  });
  return ids;
}
