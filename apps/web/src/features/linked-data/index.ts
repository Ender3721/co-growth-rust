import type { LinkedGraph, LinkedGraphKind, LinkedGraphSummary } from "./model";
import { graphTransport } from "./transport";
export type { GraphTransport, Submission } from "./transport";

export * from "./model";
export * from "./cache";

type Read = typeof import("../../api").api;
export interface LinkedGraphReader {
  resolve(read: Read, id: string, workspace?: string, signal?: AbortSignal): Promise<LinkedGraph>;
  list(read: Read, workspace: string, kind: LinkedGraphKind, signal?: AbortSignal): Promise<LinkedGraphSummary[]>;
  detail(read: Read, workspace: string, kind: LinkedGraphKind, id: string, signal: AbortSignal): Promise<LinkedGraph>;
}

// Scope results before handing them to the view or the per-session cache.
// The bound transport handles HTTP. The action session owns writes and cancellation.
async function resolve(read: Read, id: string, workspace?: string, signal?: AbortSignal) {
  const { graph } = await read<{ graph: LinkedGraph }>(`/linked-graphs/${encodeURIComponent(id)}`, { signal });
  if (!graph || graph.id !== id || !["build","conversation","document"].includes(graph.kind) ||
      (workspace && graph.team_id && graph.team_id !== workspace)) {
    throw Object.assign(new Error("linked_graph_not_found"), { status: 404 });
  }
  return graph;
}

export interface LinkedGraphRepository extends LinkedGraphReader {
  bind: typeof graphTransport;
}

export const linkedGraphReader: LinkedGraphRepository = {
  bind: graphTransport,
  resolve,
  async list(read, workspace, kind, signal) {
    const result = await read<{ graphs: LinkedGraphSummary[] }>(
      `/linked-graphs?kind=${kind}&team_id=${encodeURIComponent(workspace)}`, { signal });
    return result.graphs.filter(item => item.kind === kind && (!item.team_id || item.team_id === workspace));
  },
  async detail(read, workspace, kind, id, signal) {
    const graph = await resolve(read, id, workspace, signal);
    if (graph.kind !== kind) {
      throw Object.assign(new Error("linked_graph_not_found"), { status: 404 });
    }
    return graph;
  }
};
