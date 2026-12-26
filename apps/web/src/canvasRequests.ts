import { api, apiConditionalGet, apiServerIdentity, session } from "./api";
import { applyCanvasReply, canvasSnapshotCache, validCanvasRevision, type CanvasDeltaReply } from "./canvasCache";
import { makeCanvasDelta } from "@co-growth/contracts/graph";
import { valueEqual } from "./features/canvas-persistence/model";
import { withRelationDirection } from "./graphRelation";
import type { CanvasDetail, CanvasDraft, CanvasNode } from "./types";

type CanvasWireDetail = CanvasDetail | CanvasDeltaReply;
const confirmedChanges = new WeakMap<CanvasDetail, CanvasDeltaReply>();
const deltaBase = (base?: CanvasDetail) => base && "delta_version" in base && base.delta_version === 1
  && validCanvasRevision(base.cache_revision) ? base.cache_revision : undefined;
const deltaHeaders = (base?: CanvasDetail) => ({ "X-Canvas-Delta": deltaBase(base) ?? "1" });

async function restoreReply(id: string, signal: AbortSignal, wire: CanvasWireDetail, base?: CanvasDetail): Promise<CanvasDetail> {
  if (wire?.canvas?.id !== id) throw new Error("invalid_api_response");
  if (!("delta" in wire)) return wire;
  if (base?.canvas.id === id) {
    try {
      const detail = applyCanvasReply(base, wire);
      confirmedChanges.set(detail, wire);
      return detail;
    }
    catch { /* A missing local baseline can be recovered with one full read. */ }
  }
  return api<CanvasDetail>(`/canvases/${encodeURIComponent(id)}`, { signal, headers: deltaHeaders() });
}

export async function readCanvasChanges(id: string, signal: AbortSignal, base?: CanvasDetail, conditional = true) {
  const result = await apiConditionalGet<CanvasWireDetail>(`/canvases/${encodeURIComponent(id)}`, {
    signal, revision: conditional ? base?.cache_revision : undefined, headers: deltaHeaders(base)
  });
  return result.status === 304 ? result : { status: 200 as const, data: await restoreReply(id, signal, result.data, base) };
}

// Keep a legacy omission when the saved edge omitted direction too. Undoing
// a confirmed undirected edit still has to send the directed default.
export function canvasRequestEdges(base: CanvasDetail, draft: CanvasDraft,
  existing = new Map(base.edges.map(edge => [edge.id,edge]))) {
  return draft.edges.map(edge => {
    if (edge.directed !== undefined) return edge;
    const prior = existing.get(edge.id);
    return prior && prior.directed === undefined ? edge : withRelationDirection(edge);
  });
}

export async function writeCanvasChanges(base: CanvasDetail, draft: CanvasDraft, signal: AbortSignal) {
  const id = base.canvas.id, path = `/canvases/${encodeURIComponent(id)}`;
  const edges = new Map(base.edges.map(edge => [edge.id, edge]));
  const graph = { nodes: draft.nodes, edges: canvasRequestEdges(base, draft, edges) };
  const common = { title: draft.title, version: base.canvas.version };
  const revision = deltaBase(base);
  let body;
  if (revision) {
    const nodes = new Map(base.nodes.map(node => [node.id, node]));
    const delta = makeCanvasDelta(revision, graph, node => {
      const old = nodes.get(node.id);
      if (old === node) return "node";
      if (!old || !valueEqual(old.media, node.media)) return;
      const keys = new Set([...Object.keys(old), ...Object.keys(node)] as (keyof CanvasNode)[]);
      for (const key of keys) if (key !== "media" && !valueEqual(old[key], node[key])) return "media";
      return "node";
    }, edge => valueEqual(edges.get(edge.id), edge));
    body = { ...common, delta };
  } else body = { ...common, ...graph };
  const saved = await api<CanvasWireDetail>(path, {
    method: "PUT", signal, headers: deltaHeaders(base), body: JSON.stringify(body)
  });
  return restoreReply(id, signal, saved, base);
}

const interrupted = () => new DOMException("Aborted", "AbortError");

function retryPause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(interrupted()); };
    const timer = setTimeout(() => { cleanup(); resolve(); }, 250);
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
  });
}

// Only canvas reads may be replayed. A save or AI request must never be submitted twice.
export async function loadCanvasResource<T>(path: string, signal: AbortSignal, timeoutMs = 180000): Promise<T> {
  return retryCanvasRead(signal, timeoutMs, requestSignal => api<T>(path, { signal: requestSignal }));
}

async function retryCanvasRead<T>(signal: AbortSignal, timeoutMs: number, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw interrupted();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    try {
      return await read(controller.signal);
    } catch (error) {
      if (signal.aborted) throw interrupted();
      const status = (error as { status?: number })?.status;
      const transient = error instanceof Error && ["api_unreachable", "request_timeout", "invalid_api_response"].includes(error.message);
      if (attempt > 0 || (!transient && ![502, 503, 504].includes(status || 0))) throw error;
    } finally {
      clearTimeout(timer); signal.removeEventListener("abort", abort);
    }
    await retryPause(signal);
  }
}

export function invalidateCanvasCache(userId: string, id: string): Promise<unknown> {
  return canvasSnapshotCache.invalidate(apiServerIdentity, userId, id);
}

export function clearCanvasCacheForUser(userId: string): Promise<unknown> {
  return canvasSnapshotCache.clearScope(apiServerIdentity, userId);
}

export function rememberSavedCanvas(userId: string, detail: CanvasDetail): Promise<void> {
  const token = session.token;
  if (!userId || !token || !detail?.canvas?.id) return Promise.resolve();
  const lease = canvasSnapshotCache.capture(apiServerIdentity, userId, detail.canvas.id, () => session.token === token);
  return canvasSnapshotCache.writeSaved(lease, detail, confirmedChanges.get(detail));
}

function optionalSnapshot(pending: Promise<CanvasDetail | undefined>, signal: AbortSignal, timeoutMs: number) {
  return new Promise<CanvasDetail | undefined>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(interrupted()); };
    // Storage is optional. A blocked IDB queue must not hold up ordinary network reads.
    const timer = setTimeout(() => { cleanup(); resolve(undefined); }, Math.min(120, timeoutMs));
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
    pending.then(value => { cleanup(); resolve(value); }, () => { cleanup(); resolve(undefined); });
  });
}

// Desktop opens opt in explicitly. A local snapshot can paint immediately; the
// returned promise always reports online validation. The caller keeps a shown
// snapshot on transient failures and removes it when access is denied.
export async function loadCachedCanvasDetail({ userId, id, signal, timeoutMs = 180000, onCached }: {
  userId: string; id: string; signal: AbortSignal; timeoutMs?: number; onCached?: (detail: CanvasDetail) => void;
}): Promise<CanvasDetail> {
  if (signal.aborted) throw interrupted();
  const path = `/canvases/${encodeURIComponent(id)}`;
  const token = session.token;
  if (!userId || !token) return loadCanvasResource<CanvasDetail>(path, signal, timeoutMs);
  const lease = canvasSnapshotCache.capture(apiServerIdentity, userId, id, () => session.token === token && !signal.aborted);
  const assertCurrent = () => {
    // Reading the live token also handles another tab changing localStorage.
    if (signal.aborted || session.token !== token || !canvasSnapshotCache.current(lease)) throw interrupted();
  };
  let validating = true;
  const lookup = canvasSnapshotCache.read(lease).then(cached => {
    if (cached && validating && canvasSnapshotCache.current(lease)) onCached?.(cached);
    return cached;
  });
  try {
    const cached = await optionalSnapshot(lookup, signal, timeoutMs);
    assertCurrent();
    return await retryCanvasRead(signal, timeoutMs, async requestSignal => {
      assertCurrent();
      const result = await readCanvasChanges(id, requestSignal, cached);
      assertCurrent();
      if (result.status === 304) {
        if (!cached || !validCanvasRevision(cached.cache_revision)) throw new Error("invalid_api_response");
        // Refresh eviction recency only after online access and revision validation.
        void canvasSnapshotCache.touch(lease);
        return cached;
      }
      const detail = result.data;
      if (detail?.canvas?.id !== id || !Array.isArray(detail.nodes) || !Array.isArray(detail.edges)) throw new Error("invalid_api_response");
      if (validCanvasRevision(detail.cache_revision)) void canvasSnapshotCache.write(lease, detail, confirmedChanges.get(detail));
      else void invalidateCanvasCache(userId, id);
      return detail;
    });
  } catch (error) {
    assertCurrent();
    const status = (error as { status?: number })?.status;
    if (status === 401) void clearCanvasCacheForUser(userId);
    else if (status === 403 || status === 404) void invalidateCanvasCache(userId, id);
    throw error;
  } finally { validating = false; }
}
