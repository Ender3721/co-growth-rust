import { useCallback, useSyncExternalStore } from "react";
import { useStoreApi, useUpdateNodeInternals } from "@xyflow/react";

type FlowStore = ReturnType<typeof useStoreApi>;
// useStoreApi returns a wrapper per consumer; getState identifies the actual
// canvas store so all nodes share one queue instead of one queue per card.
const controllers = new WeakMap<FlowStore["getState"], DetailController>();
const TILE_SIZE = 640;
const CARDS_PER_FRAME = 12;

// React Flow schedules a full store update for every call, even for a single ID.
// Collect one commit's layout effects per canvas. A cleanup only owns its own ID
// registration, including when StrictMode immediately mounts the card again.
const refreshes = new WeakMap<FlowStore["getState"], Map<string, symbol>>();
export function useCardInternals() {
  const { getState } = useStoreApi();
  const update = useUpdateNodeInternals();
  return useCallback((id: string) => {
    let batch = refreshes.get(getState);
    if (!batch) {
      batch = new Map();
      refreshes.set(getState, batch);
      const pending = batch;
      queueMicrotask(() => {
        refreshes.delete(getState);
        const { nodeLookup, domNode } = getState();
        if (!domNode?.isConnected) return;
        const ids = [...pending.keys()].filter(key => nodeLookup.has(key));
        if (ids.length) update(ids);
      });
    }
    const key = Symbol();
    batch.set(id, key);
    return () => { if (batch.get(id) === key) batch.delete(id); };
  }, [getState, update]);
}

// Detail and title-fill preferences are independent. A small dead band keeps
// wheel/trackpad reversals from repeatedly mounting and suspending the cards.
class DetailController {
  private overview: boolean;
  private listeners = new Set<() => void>();
  private unsubscribe?: () => void;
  private jobs = new Map<string, () => void>();
  private frame = 0;
  constructor(private store: FlowStore) {
    this.overview = store.getState().transform[2] < 0.20;
  }
  private update = () => {
    const zoom = this.store.getState().transform[2];
    const next = this.overview ? zoom < 0.25 : zoom < 0.20;
    if (next !== this.overview) {
      this.overview = next;
      this.listeners.forEach(notify => notify());
    }
  };
  snapshot = () => this.overview;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    if (!this.unsubscribe) {
      this.update();
      this.unsubscribe = this.store.subscribe((state, previous) => {
        if (state.transform[2] !== previous.transform[2]) this.update();
      });
    }
    return () => {
      this.listeners.delete(notify);
      if (!this.listeners.size) {
        this.unsubscribe?.(); this.unsubscribe = undefined;
        cancelAnimationFrame(this.frame); this.frame = 0; this.jobs.clear();
      }
    };
  };
  // Waiting nodes keep their previews. Moving out of range cancels the job.
  enqueue = (id: string, commit: () => void) => {
    this.jobs.set(id, commit);
    if (!this.frame) this.frame = requestAnimationFrame(this.flush);
    return () => { if (this.jobs.get(id) === commit) this.jobs.delete(id); };
  };
  private flush = () => {
    this.frame = 0;
    // Re-evaluate spatial priority after a pan, zoom or rearrangement. Limit
    // even a single tile: imported cards can all start at the same coordinates.
    const { nodeLookup, width, height, transform: [tx, ty, zoom] } = this.store.getState();
    const cx = (width / 2 - tx) / zoom, cy = (height / 2 - ty) / zoom;
    let nearest = Infinity;
    const next: string[] = [];
    for (const id of this.jobs.keys()) {
      const node = nodeLookup.get(id);
      if (!node) { this.jobs.delete(id); continue; }
      const { x, y } = node.internals.positionAbsolute;
      const dx = (Math.floor((x + (node.measured.width ?? 0) / 2) / TILE_SIZE) + 0.5) * TILE_SIZE - cx;
      const dy = (Math.floor((y + (node.measured.height ?? 0) / 2) / TILE_SIZE) + 0.5) * TILE_SIZE - cy;
      const distance = dx * dx + dy * dy;
      if (distance < nearest) { nearest = distance; next.length = 0; }
      if (distance === nearest && next.length < CARDS_PER_FRAME) next.push(id);
    }
    for (const id of next) {
      const commit = this.jobs.get(id);
      this.jobs.delete(id);
      commit?.();
    }
    if (this.jobs.size) this.frame = requestAnimationFrame(this.flush);
  };
}

export function useCanvasDetail(store: FlowStore) {
  let controller = controllers.get(store.getState);
  if (!controller) { controller = new DetailController(store); controllers.set(store.getState, controller); }
  const overview = useSyncExternalStore(controller.subscribe, controller.snapshot);
  return { overview, enqueue: controller.enqueue };
}
