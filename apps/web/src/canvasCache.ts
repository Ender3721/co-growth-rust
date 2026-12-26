import { restoreCanvasDelta, type CanvasGraphDelta } from "@co-growth/contracts/graph";
import type { CanvasDetail, CanvasEdge, CanvasNode } from "./types";

export type CanvasDeltaReply = Omit<CanvasDetail, "nodes" | "edges"> & {
  delta_version: 1; delta: CanvasGraphDelta<CanvasNode, CanvasEdge>;
};
export function applyCanvasReply(base: CanvasDetail, { delta, ...metadata }: CanvasDeltaReply): CanvasDetail {
  return { ...metadata, ...restoreCanvasDelta(base.cache_revision, base, delta) };
}

// These are storage bounds, never freshness/permission deadlines. Every open is validated online.
export const CANVAS_CACHE_LIMITS = { count: 12, bytes: 32 * 1024 * 1024 };
export type CanvasCacheRecord = {
  key: string; scope: string; id: string; format: 1; revision?: string; saved?: true;
  json: string; bytes: number; touched: number; patches?: string[]; canvasVersion?: number;
};
export type CanvasCacheStore = {
  read(key: string): Promise<unknown>;
  write(record: CanvasCacheRecord, limits: typeof CANVAS_CACHE_LIMITS): Promise<void>;
  append?(record: CanvasCacheRecord, base: string, patch: string, limits: typeof CANVAS_CACHE_LIMITS): Promise<boolean>;
  touch?(key: string, touched: number): Promise<void>;
  remove(key: string): Promise<void>;
  clearScope(scope: string): Promise<void>;
};
type Lease = { scope: string; key: string; id: string; session: number; version: number; authenticated?: () => boolean };
const scopeKey = (server: string, userId: string) => JSON.stringify([server, userId]);
const entryKey = (scope: string, id: string) => JSON.stringify([scope, id]);
export const validCanvasRevision = (value: unknown): value is string => typeof value === "string" && /^"canvas-v[12]-[a-f0-9]{64}"$/.test(value);

function validDetail(value: unknown, id: string): value is CanvasDetail {
  const detail = value as CanvasDetail | undefined;
  return Boolean(detail?.canvas?.id === id && typeof detail.canvas.title === "string" &&
    Number.isFinite(detail.canvas.version) && Array.isArray(detail.nodes) && Array.isArray(detail.edges) &&
    detail.nodes.every(node => node && typeof node.id === "string" && typeof node.content === "string" && Number.isFinite(node.x) && Number.isFinite(node.y)) &&
    detail.edges.every(edge => edge && typeof edge.id === "string" && typeof edge.source === "string" && typeof edge.target === "string"));
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("cache_unavailable")); return; }
    let done = false;
    const timer = setTimeout(() => { done = true; reject(new Error("cache_unavailable")); }, 750);
    const request = indexedDB.open("cg.desktop.canvas-cache.v1", 3);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (event.oldVersion < 2) {
        if (db.objectStoreNames.contains("snapshots")) db.deleteObjectStore("snapshots");
        db.createObjectStore("snapshots", { keyPath: "key" });
        const store = db.createObjectStore("recency", { keyPath: "key" });
        store.createIndex("scope", "scope"); store.createIndex("touched", ["touched", "bytes"]);
      }
      // Existing v2 snapshots are valid starting points for the first delta.
      db.createObjectStore("patches");
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (done) { request.result.close(); return; }
      done = true; resolve(request.result);
    };
    request.onerror = () => { clearTimeout(timer); done = true; reject(request.error); };
  });
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, result: (value: T) => void, recency: IDBObjectStore, patches: IDBObjectStore) => void): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["snapshots", "recency", "patches"], mode);
      let value: T;
      const timer = setTimeout(() => { try { tx.abort(); } catch { /* Already finished. */ } reject(new Error("cache_unavailable")); }, 750);
      tx.oncomplete = () => { clearTimeout(timer); resolve(value); };
      tx.onerror = tx.onabort = () => { clearTimeout(timer); reject(tx.error || new Error("cache_unavailable")); };
      action(tx.objectStore("snapshots"), result => { value = result; }, tx.objectStore("recency"), tx.objectStore("patches"));
    });
  } finally { db.close(); }
}

const patchRange = (key: IDBValidKey) => IDBKeyRange.bound([key, 0], [key, Infinity]);
const maxPatches = 32;

function removeRecord(store: IDBObjectStore, recency: IDBObjectStore, patches: IDBObjectStore, key: IDBValidKey) {
  store.delete(key); recency.delete(key); patches.delete(patchRange(key));
}

function updateRecency(store: IDBObjectStore, recency: IDBObjectStore, patches: IDBObjectStore, record: CanvasCacheRecord, limits: typeof CANVAS_CACHE_LIMITS) {
  const { key, scope, bytes, touched, revision, saved, canvasVersion } = record;
  recency.put({ key, scope, bytes, touched, revision, saved, canvasVersion, depth: record.patches?.length ?? 0 });
  const rows: Array<{ key: IDBValidKey; bytes: number }> = [];
  let total = 0;
  const cursor = recency.index("touched").openKeyCursor();
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (row) {
      const size = Number((row.key as number[])[1]);
      if (!Number.isFinite(size) || size < 0) removeRecord(store, recency, patches, row.primaryKey);
      else { rows.push({ key: row.primaryKey, bytes: size }); total += size; }
      row.continue(); return;
    }
    while (rows.length > limits.count || total > limits.bytes) {
      const oldest = rows.shift(); if (!oldest) break;
      removeRecord(store, recency, patches, oldest.key); total -= oldest.bytes;
    }
  };
}

export function indexedCanvasCacheStore(): CanvasCacheStore {
  return {
    read: key => transact("readonly", (store, result, recency, patches) => {
      const snapshot = store.get(key), header = recency.get(key);
      header.onsuccess = () => {
        if (!snapshot.result || !header.result?.depth) { result(snapshot.result); return; }
        const journal = patches.getAll(patchRange(key));
        journal.onsuccess = () => result({ ...snapshot.result, ...header.result, patches: journal.result });
      };
    }),
    write: (record, limits) => transact<void>("readwrite", (store, _result, recency, patches) => {
      const header = recency.get(record.key);
      header.onsuccess = () => {
        if (header.result?.canvasVersion > (record.canvasVersion ?? Infinity)) return;
        const { patches: journal, ...snapshot } = record;
        store.put(snapshot);
        patches.delete(patchRange(record.key));
        journal?.forEach((patch, index) => patches.put(patch, [record.key, index]));
        updateRecency(store, recency, patches, record, limits);
      };
    }),
    append: (record, base, patch, limits) => transact<boolean>("readwrite", (store, result, recency, patches) => {
      const header = recency.get(record.key);
      header.onsuccess = () => {
        const depth = (record.patches?.length ?? 1) - 1;
        if (header.result?.revision !== base || header.result?.depth !== depth) { result(false); return; }
        patches.put(patch, [record.key, depth]);
        updateRecency(store, recency, patches, record, limits);
        result(true);
      };
    }),
    touch: (key, touched) => transact<void>("readwrite", (_store, _result, recency) => {
      const request = recency.get(key);
      request.onsuccess = () => { if (request.result) recency.put({ ...request.result, touched }); };
    }),
    remove: key => transact<void>("readwrite", (store, _result, recency, patches) => removeRecord(store, recency, patches, key)),
    clearScope: scope => transact<void>("readwrite", (store, _result, recency, patches) => {
      const cursor = recency.index("scope").openKeyCursor(IDBKeyRange.only(scope));
      cursor.onsuccess = () => { const row = cursor.result; if (row) { removeRecord(store, recency, patches, row.primaryKey); row.continue(); } };
    })
  };
}

export class CanvasSnapshotCache {
  private memory = new Map<string, CanvasCacheRecord>();
  private versions = new Map<string, number>();
  private activeScope: string | null = null;
  private session = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private store: CanvasCacheStore = indexedCanvasCacheStore(), private limits = CANVAS_CACHE_LIMITS) {}

  private persist<T>(work: () => Promise<T>): Promise<T | undefined> {
    const pending = this.queue.then(work).catch(() => undefined);
    this.queue = pending; return pending;
  }
  capture(server: string, userId: string, id: string, authenticated?: () => boolean): Lease {
    const scope = scopeKey(server, userId);
    if (this.activeScope !== scope) {
      this.resetSession(); this.activeScope = scope;
    }
    const key = entryKey(scope, id);
    return { scope, key, id, session: this.session, version: this.versions.get(key) || 0, authenticated };
  }
  current(lease: Lease) {
    return this.activeScope === lease.scope && this.session === lease.session && (this.versions.get(lease.key) || 0) === lease.version && (!lease.authenticated || lease.authenticated());
  }
  private remember(record: CanvasCacheRecord) {
    this.memory.delete(record.key); this.memory.set(record.key, record);
    let bytes = [...this.memory.values()].reduce((total, row) => total + row.bytes, 0);
    for (const [key, row] of this.memory) {
      if (this.memory.size <= this.limits.count && bytes <= this.limits.bytes) break;
      this.memory.delete(key); bytes -= row.bytes;
    }
  }
  async read(lease: Lease): Promise<CanvasDetail | undefined> {
    if (!this.current(lease)) return;
    const raw = this.memory.get(lease.key) || await this.persist(() => this.store.read(lease.key));
    if (!this.current(lease) || !raw) return;
    const record = (this.memory.get(lease.key) ?? raw) as CanvasCacheRecord;
    try {
      const patches = record.patches ?? [];
      if (record.format !== 1 || record.scope !== lease.scope || record.key !== lease.key || record.id !== lease.id ||
        !(validCanvasRevision(record.revision) || record.saved === true && record.revision === undefined) ||
        typeof record.json !== "string" || !Array.isArray(patches) || patches.length > maxPatches ||
        record.bytes !== 2 * patches.reduce((size, patch) => size + patch.length, record.json.length) || record.bytes > this.limits.bytes) throw new Error("invalid_cache");
      let detail: CanvasDetail = JSON.parse(record.json);
      for (const patch of patches) {
        const change: CanvasDeltaReply = JSON.parse(patch);
        if (detail.canvas.id !== lease.id || change.canvas.id !== lease.id || change.delta_version !== 1) throw new Error("invalid_cache");
        detail = applyCanvasReply(detail, change);
      }
      if (!validDetail(detail, lease.id) || detail.cache_revision !== record.revision) throw new Error("invalid_cache");
      this.remember({ ...record, touched: Date.now() });
      return detail;
    } catch {
      this.memory.delete(lease.key);
      void this.persist(() => this.store.remove(lease.key));
      return;
    }
  }
  async write(lease: Lease, detail: CanvasDetail, change?: CanvasDeltaReply): Promise<void> {
    return this.writeSnapshot(lease, detail, false, change);
  }
  // Only successful save responses may be retained without a server validator.
  // They can paint immediately, but the next read still requires a full GET.
  async writeSaved(lease: Lease, detail: CanvasDetail, change?: CanvasDeltaReply): Promise<void> {
    if (!this.current(lease)) return;
    // Expire older GETs synchronously while keeping their confirmed disk baseline.
    const version = lease.version + 1;
    this.versions.set(lease.key, version);
    return this.writeSnapshot({ ...lease, version }, { ...detail, cache_revision: validCanvasRevision(detail.cache_revision) ? detail.cache_revision : undefined }, true, change);
  }
  private async writeSnapshot(lease: Lease, detail: CanvasDetail, saved: boolean, change?: CanvasDeltaReply): Promise<void> {
    if (!this.current(lease) || !saved && !validCanvasRevision(detail.cache_revision) || !validDetail(detail, lease.id)) return;
    const previous = this.memory.get(lease.key);
    if (change && previous && validCanvasRevision(detail.cache_revision) && change.cache_revision === detail.cache_revision &&
        previous.revision === change.delta.base_revision && (previous.patches?.length ?? 0) < maxPatches) {
      const patch = JSON.stringify(change);
      const bytes = previous.bytes + patch.length * 2;
      if (bytes <= this.limits.bytes) {
        const record: CanvasCacheRecord = { ...previous, revision: detail.cache_revision, canvasVersion: detail.canvas.version,
          saved: saved || undefined, patches: [...(previous.patches ?? []), patch], bytes, touched: Date.now() };
        this.remember(record);
        await this.persist(async () => {
          if (!this.current(lease)) return;
          if (await this.store.append?.(record, change.delta.base_revision, patch, this.limits)) return;
          // Another tab may have evicted/replaced the baseline. Install the
          // complete immutable local chain atomically, without another GET.
          if (this.current(lease)) await this.store.write(record, this.limits);
        });
        return;
      }
    }
    let json: string;
    try { json = JSON.stringify(detail); } catch { return; }
    const bytes = json.length * 2;
    if (bytes > this.limits.bytes) {
      this.memory.delete(lease.key); await this.persist(() => this.store.remove(lease.key)); return;
    }
    const record: CanvasCacheRecord = { format: 1, key: lease.key, scope: lease.scope, id: lease.id, revision: detail.cache_revision,
      canvasVersion: detail.canvas.version, ...(saved ? { saved: true as const } : {}), json, bytes, touched: Date.now() };
    this.remember(record);
    await this.persist(async () => { if (this.current(lease)) await this.store.write(record, this.limits); });
  }
  touch(lease: Lease): Promise<unknown> {
    return this.persist(async () => {
      if (this.current(lease) && this.store.touch) await this.store.touch(lease.key, Date.now());
    });
  }
  invalidate(server: string, userId: string, id: string): Promise<unknown> {
    const key = entryKey(scopeKey(server, userId), id);
    this.versions.set(key, (this.versions.get(key) || 0) + 1); this.memory.delete(key);
    return this.persist(() => this.store.remove(key));
  }
  clearScope(server: string, userId: string): Promise<unknown> {
    const scope = scopeKey(server, userId);
    if (scope === this.activeScope) { this.session++; this.memory.clear(); this.versions.clear(); }
    return this.persist(() => this.store.clearScope(scope));
  }
  resetSession() {
    const scope = this.activeScope;
    this.session++; this.activeScope = null; this.memory.clear(); this.versions.clear();
    if (scope) void this.persist(() => this.store.clearScope(scope));
  }
  flush(): Promise<unknown> { return this.queue; }
}

export const canvasSnapshotCache = new CanvasSnapshotCache();
