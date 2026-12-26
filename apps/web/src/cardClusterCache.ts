export type ClusterPoint = {
  card_id: string; title: string; summary: string; x: number; y: number; z: number;
  cluster_id: number; cluster_label: string; outlier: boolean;
};
export type ClusterData = {
  cache_revision?: string; model: string; projection: string; clustering_method: string;
  cluster_count: number; total_card_count: number; clustered_card_count: number; skipped_count: number;
  cached: boolean; generated_at?: string | null; status?: "pending" | "ready"; pending_card_count?: number;
  clusters: Array<{ id: number; label: string; count: number; color: string; outlier: boolean }>;
  points: ClusterPoint[];
};
export type CardClusterStore<T> = {
  read(identity: string): Promise<T | undefined>;
  write(identity: string, data: T): Promise<void>;
  clear(): void | Promise<void>;
};
type Event = "update" | "invalidate" | "reset";
type Fetcher<T> = (options: { revision?: string; signal: AbortSignal }) => Promise<{ status: 304 } | { status: 200; data: T }>;
const superseded = () => new Error("card_cluster_cache_superseded");

/** One authenticated scope, shared across view remounts. Old requests cannot refill it. */
export class CardClusterReadCache<T extends { cache_revision?: string }> {
  private owner = "";
  private generation = 0;
  private entry?: T;
  private pending?: { controller: AbortController; promise: Promise<T>; identity: string };
  private listeners = new Set<(event: Event) => void>();
  constructor(private store?: CardClusterStore<T>) {}
  peek(identity: string) { return this.owner === identity ? this.entry : undefined; }
  subscribe(listener: (event: Event) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit(event: Event) { for (const listener of this.listeners) listener(event); }
  resetSession() {
    this.generation++; this.pending?.controller.abort(); this.pending = undefined; this.owner = ""; this.entry = undefined;
    void Promise.resolve(this.store?.clear()).catch(() => {}); this.emit("reset");
  }
  invalidate() {
    this.generation++; this.pending?.controller.abort(); this.pending = undefined; this.entry = undefined;
    void Promise.resolve(this.store?.clear()).catch(() => {}); this.emit("invalidate");
  }
  load(identity: string, fetcher: Fetcher<T>, options: { force?: boolean } = {}): Promise<T> {
    if (this.owner && this.owner !== identity) this.resetSession();
    this.owner = identity;
    if (!options.force && this.pending?.identity === identity) return this.pending.promise;
    if (this.pending) { this.generation++; this.pending.controller.abort(); }
    const generation = this.generation, controller = new AbortController();
    const current = () => this.owner === identity && this.generation === generation && !controller.signal.aborted;
    const task = { controller, identity, promise: undefined! as Promise<T> };
    task.promise = (async () => {
      try {
        if (!this.entry && this.store && !options.force) {
          const saved = await this.store.read(identity).catch(() => undefined);
          if (!current()) throw superseded();
          if (saved) { this.entry = saved; this.emit("update"); }
          if (!current()) throw superseded();
        }
        const response = await fetcher({ revision: options.force ? undefined : this.entry?.cache_revision, signal: controller.signal });
        if (!current()) throw superseded();
        if (response.status === 304) {
          if (!this.entry) throw new Error("card_cluster_cache_missing");
          return this.entry;
        }
        this.entry = response.data; this.emit("update");
        if (!current()) throw superseded();
        if (this.store) await this.store.write(identity, response.data).catch(() => {});
        if (!current()) throw superseded();
        return response.data;
      } catch (error) {
        if (!current()) throw superseded();
        if ([401, 403].includes(Number((error as { status?: number }).status))) {
          this.entry = undefined; this.generation++;
          await Promise.resolve(this.store?.clear()).catch(() => {}); this.emit("reset");
        }
        throw error;
      } finally { if (this.pending === task) this.pending = undefined; }
    })();
    this.pending = task; return task.promise;
  }
}

const storageKey = "cg.card-cluster.snapshot.v1";
// A token fingerprint partitions the tab's disposable cache; credentials are never stored here.
function tabStore(): CardClusterStore<ClusterData> {
  let serial = 0;
  async function scope(identity: string) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
    return [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, "0")).join("");
  }
  return {
    async read(identity) {
      const version = serial, key = await scope(identity);
      if (version !== serial) return;
      const row = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (row?.scope !== key || !Array.isArray(row.data?.points) || !Array.isArray(row.data?.clusters)) return;
      return row.data as ClusterData;
    },
    async write(identity, data) {
      const version = serial, key = await scope(identity);
      if (version === serial) sessionStorage.setItem(storageKey, JSON.stringify({ scope: key, data }));
    },
    clear() { serial++; try { sessionStorage.removeItem(storageKey); } catch { /* Memory caching remains available. */ } }
  };
}
export const cardClusterSnapshotCache = new CardClusterReadCache<ClusterData>(tabStore());
export const clusterCacheIdentity = (server: string, token: string) => JSON.stringify([server, token]);
export function invalidatesClusterSnapshot(path: string, method: string) {
  return !["GET", "HEAD"].includes(method.toUpperCase()) && /^\/cards(?:\/|$)/.test(path) &&
    !["/cards/cluster", "/cards/injection-check", "/cards/search", "/cards/semantic-search", "/cards/copy-to-team"].includes(path.split("?")[0]);
}
export function invalidateClusterSnapshot() {
  cardClusterSnapshotCache.invalidate();
  try { localStorage.setItem("cg.card-cluster.changed", `${Date.now()}:${Math.random()}`); } catch { /* Other tabs validate on entry. */ }
}
if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.key === "cg.card-cluster.changed") cardClusterSnapshotCache.invalidate();
});
