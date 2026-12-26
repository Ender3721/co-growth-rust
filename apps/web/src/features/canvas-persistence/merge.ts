import type { CanvasDetail, CanvasDraft, CanvasEdge, CanvasNode } from "../../types";

export function rebaseCanvasDraft(base: CanvasDetail, local: CanvasDraft, remote: CanvasDetail, preserveConflicts = true): CanvasDraft {
  const nodes = mergeById(base.nodes, local.nodes, remote.nodes);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const originals = new Map(base.nodes.map(node => [node.id, node]));
  const mine = new Map(local.nodes.map(node => [node.id, node]));
  for (const theirs of remote.nodes) {
    const before = originals.get(theirs.id), ours = mine.get(theirs.id);
    if (!preserveConflicts || !ours || !before) continue;
    const conflict = (["title", "subtitle", "content", "comment", "type"] as const).some(key =>
      !valueEqual(ours[key], before[key]) && !valueEqual(theirs[key], before[key]) && !valueEqual(ours[key], theirs[key]))
      || (ours.media || []).some(item => {
        const b = before.media?.find(m => m.id === item.id), r = theirs.media?.find(m => m.id === item.id);
        return b && r && !valueEqual(item, b) && !valueEqual(r, b) && !valueEqual(item, r);
      });
    if (!conflict) continue;
    const id = conflictId(theirs);
    if (!byId.has(id)) byId.set(id, {
      ...theirs, id, cardId: undefined, collectionCardId: undefined, canonicalUpdatedAt: undefined,
      title: `${theirs.title.slice(0, 3900)}（并发副本）`,
      x: ours.x + (ours.width || 340) + 40, y: ours.y + 40
    });
  }
  const nodeIds = new Set(byId.keys());
  for (const node of byId.values()) {
    if (node.parentNodeId && !nodeIds.has(node.parentNodeId)) byId.set(node.id, { ...node, parentNodeId: undefined });
  }
  const edges = mergeById(base.edges, local.edges, remote.edges)
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
  return {
    title: valueEqual(local.title, base.canvas.title) ? remote.canvas.title : local.title,
    nodes: [...byId.values()],
    edges
  };
}

// History receives remote changes, not the edit/delete conflict policy used for
// unsaved drafts. Build this once per sync and reuse it for both history stacks.
export function createCanvasHistoryRebaser(base: CanvasDetail, remote: CanvasDetail) {
  const nodes = historyChanges(base.nodes, remote.nodes);
  const edges = historyChanges(base.edges, remote.edges);
  const titleChanged = base.canvas.title !== remote.canvas.title;
  return (history: CanvasDraft): CanvasDraft => {
    if (!titleChanged && !nodes && !edges) return history;
    const nextNodes = nodes ? nodes(history.nodes) : history.nodes;
    const nodeIds = new Set(nextNodes.map(node => node.id));
    return {
      title: titleChanged ? remote.canvas.title : history.title,
      nodes: nextNodes.map(node => node.parentNodeId && !nodeIds.has(node.parentNodeId)
        ? { ...node, parentNodeId: undefined } : node),
      edges: (edges ? edges(history.edges) : history.edges)
        .filter(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    };
  };
}

export function rebaseCanvasHistory(base: CanvasDetail, history: CanvasDraft, remote: CanvasDetail): CanvasDraft {
  return createCanvasHistoryRebaser(base, remote)(history);
}

function historyChanges<T extends { id: string }>(before: T[], after: T[]): ((history: T[]) => T[]) | undefined {
  const remaining = new Map(before.map(item => [item.id, item]));
  const updates = new Map<string, (item?: T) => T>();
  for (const next of after) {
    const previous = remaining.get(next.id);
    remaining.delete(next.id);
    if (!previous) { updates.set(next.id, () => next); continue; }
    if (previous === next) continue;
    const old = previous as Record<string, unknown>, fresh = next as Record<string, unknown>;
    const fields = [...new Set([...Object.keys(old), ...Object.keys(fresh)])]
      .filter(key => !ignored.has(key) && !valueEqual(old[key], fresh[key]));
    if (!fields.length) continue;
    const media = fields.includes("media")
      ? historyChanges((old.media || []) as { id: string }[], (fresh.media || []) as { id: string }[])
      : undefined;
    const cache = new WeakMap<T, T>();
    updates.set(next.id, item => {
      if (!item) return next;
      const cached = cache.get(item);
      if (cached) return cached;
      const result = { ...item } as Record<string, unknown>;
      for (const key of fields) {
        if (key === "media") {
          if (media) result.media = media((result.media || []) as { id: string }[]);
        } else if (Object.prototype.hasOwnProperty.call(fresh, key)) result[key] = fresh[key];
        else delete result[key];
      }
      cache.set(item, result as T);
      return result as T;
    });
  }
  if (!remaining.size && !updates.size) return undefined;
  const cache = new WeakMap<T[], T[]>();
  return history => {
    const cached = cache.get(history);
    if (cached) return cached;
    const seen = new Set<string>(), result: T[] = [];
    for (const item of history) {
      if (remaining.has(item.id)) continue;
      seen.add(item.id);
      result.push(updates.get(item.id)?.(item) || item);
    }
    for (const [id, update] of updates) if (!seen.has(id)) result.push(update());
    cache.set(history, result);
    return result;
  };
}

function mergeById<T extends { id: string }>(baseItems: T[], localItems: T[], remoteItems: T[]) {
  const baseById = new Map(baseItems.map((item) => [item.id, item]));
  const localById = new Map(localItems.map((item) => [item.id, item]));
  const remoteIds = new Set(remoteItems.map((item) => item.id));
  const merged: T[] = [];

  for (const remote of remoteItems) {
    const base = baseById.get(remote.id);
    if (!base) {
      merged.push(remote);
      continue;
    }
    const local = localById.get(remote.id);
    // Preserve an edit that raced with deletion.
    if (!local) { if (!semanticEqual(base, remote)) merged.push(remote); continue; }
    merged.push(mergeRecord(base, local, remote));
  }

  for (const local of localItems) {
    if (remoteIds.has(local.id)) continue;
    const base = baseById.get(local.id);
    if (!base || !semanticEqual(local, base)) merged.push(local);
  }
  return merged;
}

function mergeRecord<T extends { id: string }>(base: T, local: T, remote: T) {
  let merged = remote as Record<string, unknown>;
  const baseRecord = base as unknown as Record<string, unknown>;
  const localRecord = local as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(baseRecord), ...Object.keys(localRecord)])) {
    if (ignored.has(key) || valueEqual(localRecord[key], baseRecord[key])) continue;
    if (merged === remote) merged = { ...remote };
    merged[key] = key === "media"
      ? mergeById((baseRecord[key] || []) as { id: string }[], (localRecord[key] || []) as { id: string }[], (merged[key] || []) as { id: string }[])
      : localRecord[key];
  }
  return merged as T;
}

export function valueEqual(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true;
  if (left === undefined || right === undefined) return false;
  // Avoid escaping/copying whole Markdown documents just to compare two edits.
  if (typeof left === "string" && typeof right === "string" || typeof left === "boolean" && typeof right === "boolean") return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

const ignored = new Set(["createdAt", "updatedAt", "created_at", "canonicalUpdatedAt"]);
function semanticEqual(left: unknown, right: unknown) {
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => ignored.has(key) || valueEqual(a[key], b[key]));
}
function conflictId(node: CanvasNode) {
  const text = JSON.stringify([node.id, node.type, node.title, node.subtitle, node.content, node.comment, node.media]);
  // Stable across retries and lost responses; detach the copy from canonical cards.
  const hash = (seed: number) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16).padStart(8, "0");
  };
  return `conflict-${hash(2166136261)}${hash(3335557771)}${hash(1234567891)}${hash(987654319)}`;
}
