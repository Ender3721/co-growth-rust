type PendingRead = { controller: AbortController; queued: boolean; promise: Promise<void> };

/** One read per mounted canvas/session; mutations queue a fresh post-write read. */
export class CanvasCollectionRefresh {
  private generation = 0;
  private active = false;
  private pending: PendingRead | undefined;
  constructor(private readonly timeoutMs = 20_000) {}

  activate() { this.cancel(); this.active = true; }
  cancel() {
    this.generation++;
    this.active = false;
    this.pending?.controller.abort();
    this.pending = undefined;
  }

  refresh<T>(load: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void, current: () => boolean, force = false): Promise<void> {
    if (!this.active || !current()) return Promise.resolve();
    if (this.pending) {
      // The in-flight snapshot may predate the write. Discard it, then read once
      // more, coalescing any other forced refreshes that arrived meanwhile.
      if (force) this.pending.queued = true;
      return this.pending.promise;
    }
    const generation = this.generation;
    const entry: PendingRead = { controller: new AbortController(), queued: false, promise: Promise.resolve() };
    const valid = () => this.active && this.generation === generation && this.pending === entry && current();
    this.pending = entry;
    entry.promise = (async () => {
      try {
        do {
          entry.queued = false;
          const controller = new AbortController();
          entry.controller = controller;
          let rejectAbort!: (error: Error) => void;
          const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
          const onAbort = () => rejectAbort(new Error("collection_read_cancelled"));
          controller.signal.addEventListener("abort", onAbort, { once: true });
          const timer = setTimeout(() => controller.abort(), this.timeoutMs);
          try {
            // The deadline releases the single-flight slot even if a transport
            // ignores AbortSignal. A forced post-write read can then proceed.
            const value = await Promise.race([load(controller.signal), aborted]);
            if (valid() && !entry.queued) apply(value);
          } catch {
            // Keep the collection state from the canvas when offline/shared.
          } finally {
            clearTimeout(timer);
            controller.signal.removeEventListener("abort", onAbort);
          }
        } while (valid() && entry.queued);
      } finally {
        if (this.pending === entry) this.pending = undefined;
      }
    })();
    return entry.promise;
  }
}

export function equalCollectionMaps(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>) {
  return left.size === right.size && [...left].every(([nodeId, cardId]) => right.get(nodeId) === cardId);
}
