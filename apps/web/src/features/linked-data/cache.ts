import type { LinkedGraph, LinkedGraphKind, LinkedGraphSummary } from "./model";

export type LinkedGraphCacheIdentity = { userId: string; token: string };
export type LinkedGraphViewState = {
  selected?: string;
  viewport?: { x: number; y: number; zoom: number };
  expanded?: string[];
  detailsOpen?: boolean;
};
export type LinkedGraphCacheScope = { key: string; generation: number; authenticated: () => boolean };
type Lease = { scope: LinkedGraphCacheScope; key: string; serial: number };
type Entry = { scope: string; json: string; bytes: number };
// Session-only snapshots. Every entry/open still checks the server; this is not
// an offline store and never contains unconfirmed graph edits.
export class LinkedGraphReadCache {
  private entries = new Map<string, Entry>();
  private reads = new Map<string, number>();
  private owner = "";
  private generation = 0;
  private serial = 0;
  constructor(private limits = { count: 30, bytes: 12 * 1024 * 1024 }) {}
  resetSession() { this.entries.clear(); this.reads.clear(); this.owner = ""; this.generation++; }
  capture(server: string, identity: LinkedGraphCacheIdentity | null | undefined, workspaceId: string, role: string, authenticated: () => boolean): LinkedGraphCacheScope | null {
    if (!identity?.userId || !identity.token || !workspaceId || !authenticated()) return null;
    const owner = JSON.stringify([server, identity.userId, identity.token]);
    if (owner !== this.owner) { this.resetSession(); this.owner = owner; }
    return { key: JSON.stringify([server, identity.userId, workspaceId, role]), generation: this.generation, authenticated };
  }
  current(scope: LinkedGraphCacheScope | null): scope is LinkedGraphCacheScope {
    return !!scope && scope.generation === this.generation && scope.authenticated();
  }
  private key(scope: LinkedGraphCacheScope, item: string) { return JSON.stringify([scope.key, item]); }
  private read<T>(scope: LinkedGraphCacheScope | null, item: string): T | undefined {
    if (!this.current(scope)) return;
    const key = this.key(scope, item), entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key); this.entries.set(key, entry);
    return JSON.parse(entry.json) as T;
  }
  private begin(scope: LinkedGraphCacheScope | null, item: string): Lease | null {
    if (!this.current(scope)) return null;
    const key = this.key(scope, item), serial = ++this.serial;
    this.reads.delete(key); this.reads.set(key, serial);
    while (this.reads.size > 128) this.reads.delete(this.reads.keys().next().value!);
    return { scope, key, serial };
  }
  private write(lease: Lease | null, value: unknown): boolean {
    if (!lease || !this.current(lease.scope) || this.reads.get(lease.key) !== lease.serial) return false;
    const json = JSON.stringify(value), bytes = json.length * 2;
    this.entries.delete(lease.key);
    if (bytes > this.limits.bytes) return true;
    this.entries.set(lease.key, { scope: lease.scope.key, json, bytes });
    let total = [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
    while (this.entries.size > this.limits.count || total > this.limits.bytes) {
      const key = this.entries.keys().next().value!, entry = this.entries.get(key)!;
      this.entries.delete(key); total -= entry.bytes;
    }
    return true;
  }
  list(scope: LinkedGraphCacheScope | null, kind: LinkedGraphKind) { return this.read<LinkedGraphSummary[]>(scope, `list:${kind}`); }
  beginList(scope: LinkedGraphCacheScope | null, kind: LinkedGraphKind) { return this.begin(scope, `list:${kind}`); }
  finishList(lease: Lease | null, graphs: LinkedGraphSummary[]) { return this.write(lease, graphs); }
  graph(scope: LinkedGraphCacheScope | null, id: string) { return this.read<LinkedGraph>(scope, `graph:${id}`); }
  beginGraph(scope: LinkedGraphCacheScope | null, id: string) { return this.begin(scope, `graph:${id}`); }
  finishGraph(lease: Lease | null, graph: LinkedGraph) { return this.write(lease, graph); }
  remember(scope: LinkedGraphCacheScope | null, graph: LinkedGraph) { return this.write(this.beginGraph(scope, graph.id), graph); }
  view(scope: LinkedGraphCacheScope | null, id: string) { return this.read<LinkedGraphViewState>(scope, `view:${id}`); }
  rememberView(scope: LinkedGraphCacheScope | null, id: string, view: LinkedGraphViewState) { this.write(this.begin(scope, `view:${id}`), view); }
  replaceList(scope: LinkedGraphCacheScope | null, kind: LinkedGraphKind, graphs: LinkedGraphSummary[]) { this.write(this.beginList(scope, kind), graphs); }
  removeGraph(scope: LinkedGraphCacheScope | null, id: string) {
    if (!this.current(scope)) return;
    for (const item of [`graph:${id}`, `view:${id}`]) {
      const lease = this.begin(scope, item);
      if (lease) this.entries.delete(lease.key);
    }
  }
  clearScope(scope: LinkedGraphCacheScope | null) {
    if (!this.current(scope)) return;
    for (const [key, entry] of this.entries) if (entry.scope === scope.key) this.entries.delete(key);
    for (const key of this.reads.keys()) if (JSON.parse(key)[0] === scope.key) this.reads.delete(key);
  }
}
export const linkedGraphCache = new LinkedGraphReadCache();
