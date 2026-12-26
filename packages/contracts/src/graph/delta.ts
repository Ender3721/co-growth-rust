type Identified = { id: string };
type MediaNode = Identified & { media?: unknown };
export type CanvasGraphDelta<N extends MediaNode, E extends Identified> = {
  base_revision: string;
  nodes: (string | N | { without_media: Omit<N, "media"> })[];
  edges: (string | E)[];
};

// The lists describe the complete result and preserve order. An ID reuses the
// corresponding item from this exact revision. A missing ID means deletion.
export function makeCanvasDelta<N extends MediaNode, E extends Identified>(
  revision: string, graph: { nodes: N[]; edges: E[] },
  reuseNode: (node: N) => "node" | "media" | undefined, reuseEdge: (edge: E) => boolean
): CanvasGraphDelta<N, E> {
  return {
    base_revision: revision,
    nodes: graph.nodes.map(node => {
      const reuse = reuseNode(node);
      if (reuse === "node") return node.id;
      if (reuse === "media") {
        const { media: _media, ...fields } = node;
        return { without_media: fields };
      }
      return node;
    }),
    edges: graph.edges.map(edge => reuseEdge(edge) ? edge.id : edge)
  };
}

export function restoreCanvasDelta<N extends MediaNode, E extends Identified>(
  revision: string | undefined, base: { nodes: N[]; edges: E[] }, delta: CanvasGraphDelta<N, E>
): { nodes: N[]; edges: E[] } {
  if (!revision || revision !== delta.base_revision) throw new Error("canvas_delta_base_mismatch");
  const nodes = new Map(base.nodes.map(node => [node.id, node]));
  const edges = new Map(base.edges.map(edge => [edge.id, edge]));
  function previous<T>(items: Map<string, T>, id: string) {
    const item = items.get(id);
    if (!item) throw new Error("canvas_delta_reference_missing");
    return item;
  }
  return {
    nodes: delta.nodes.map(entry => {
      if (typeof entry === "string") return previous(nodes, entry);
      if (!("without_media" in entry)) return entry;
      const fields = entry.without_media;
      return { ...fields, media: previous(nodes, fields.id).media } as N;
    }),
    edges: delta.edges.map(entry => typeof entry === "string" ? previous(edges, entry) : entry)
  };
}
