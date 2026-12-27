import { envelopeBinding, objectOf } from "../../canvasObjects";
import type { CanvasDraft } from "../../types";
import { t } from "../../i18n";

export type Box = { x: number; y: number; width: number; height: number };
export type Vertex = Box & { id: string; title: string; content: string; kind: string };
export type Frame = Vertex & { members: string[] };
export type Link = { id: string; source: string; target: string; label: string; directed: boolean; kind: string };
export type ExchangeGraph = {
  title: string;
  nodes: Vertex[];
  frames: Frame[];
  edges: Link[];
  includeContent: boolean;
};
export type Projection = {
  selected?: ReadonlySet<string>;
  includeContent?: boolean;
  /** CGraph records the relation type independently from its display label. */
  relationKind?: (id: string) => string | undefined;
};

const coordinate = (value: number) => Number.isFinite(value) ? value : 0;
const size = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;

/** A detached, allowlisted view. No source IDs, handles, links to media, history or account fields. */
export function projectGraph(draft: CanvasDraft, options: Projection = {}): ExchangeGraph {
  const nodes: Vertex[] = [], frames: Frame[] = [], edges: Link[] = [];
  const ids = new Map<string, string>();
  const includeContent = options.includeContent !== false;
  const all = new Set<string>();
  for (const n of draft.nodes) {
    if (!n.id || all.has(n.id)) throw Error(t("图数据包含重复节点"));
    all.add(n.id);
    if (options.selected && !options.selected.has(n.id)) continue;
    const drawing = objectOf(n), group = envelopeBinding(drawing);
    const id = group ? "g" + (frames.length + 1) : "n" + (nodes.length + 1);
    ids.set(n.id, id);
    const vertex = {
      id, title: n.title, content: includeContent ? n.content : "", kind: drawing?.kind ?? n.type,
      x: coordinate(n.x), y: coordinate(n.y), width: size(n.width, 320), height: size(n.height, 210)
    };
    if (group) frames.push({ ...vertex, members: group.memberIds });
    else nodes.push(vertex);
  }
  for (const frame of frames) {
    frame.members = [...new Set(frame.members.flatMap(id => ids.has(id) ? [ids.get(id)!] : []))];
  }
  const edgeIds = new Set<string>();
  for (const e of draft.edges) {
    if (!e.id || edgeIds.has(e.id)) throw Error(t("图数据包含重复连线"));
    edgeIds.add(e.id);
    if (!all.has(e.source) || !all.has(e.target)) throw Error(t("图连线引用了不存在的节点"));
    const source = ids.get(e.source), target = ids.get(e.target);
    if (source && target) edges.push({
      id: "e" + (edges.length + 1), source, target,
      directed: e.directed !== false, label: e.label, kind: options.relationKind?.(e.id) ?? e.role ?? ""
    });
  }
  return { title: draft.title, nodes, frames, edges, includeContent };
}

/** A frame has no graph-theoretic meaning. Keep it as a vertex only if a link actually uses it. */
export function topology(graph: ExchangeGraph): Vertex[] {
  if (!graph.frames.length) return graph.nodes;
  const endpoints = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]));
  return [...graph.nodes, ...graph.frames.filter(frame => endpoints.has(frame.id))];
}
export function mixedDirections(graph: ExchangeGraph): boolean {
  return graph.edges.some(edge => edge.directed) && graph.edges.some(edge => !edge.directed);
}
export function textOf(node: Vertex) {
  return [node.title, node.content].filter(Boolean).join("\n\n");
}
export const center = (n: Box) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 });

/** Draw.io needs an explicit intermediate point for parallel, opposite and self links. */
export function connectors(graph: ExchangeGraph) {
  const nodes = new Map([...graph.nodes, ...graph.frames].map(n => [n.id, n]));
  const counts = new Map<string, number>(), seen = new Map<string, number>();
  const key = (e: Link) => e.source < e.target ? e.source + "/" + e.target : e.target + "/" + e.source;
  for (const e of graph.edges) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
  return graph.edges.map(edge => {
    const from = nodes.get(edge.source)!, to = nodes.get(edge.target)!;
    const a = center(from), b = center(to);
    const pair = key(edge), index = seen.get(pair) ?? 0;
    seen.set(pair, index + 1);
    const points: {x: number; y: number}[] = [];
    if (from === to) {
      const d = 35 + index * 26;
      points.push({ x: from.x + from.width + d, y: a.y },
        { x: from.x + from.width + d, y: from.y - d }, { x: a.x, y: from.y - d });
    } else {
      const offset = (index - (counts.get(pair)! - 1) / 2) * 48 * (edge.source < edge.target ? 1 : -1);
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (!length) points.push({ x: from.x + from.width + 48 + index * 32, y: from.y - 48 });
      else if (offset) points.push({ x: (a.x + b.x) / 2 - dy / length * offset, y: (a.y + b.y) / 2 + dx / length * offset });
    }
    return { edge, from, to, points };
  });
}

/** Grow a standalone note downward only when there is clear space below.
 * Conservative column bounds avoid pairwise collision checks on large canvases.
 * Draw.io keeps the complete editable string even beyond the preview height. */
export function drawioLayout(graph: ExchangeGraph): ExchangeGraph {
  if (!graph.includeContent || !graph.nodes.length) return graph;
  const occupied = new Set(graph.edges.flatMap(e => [e.source, e.target]));
  for (const f of graph.frames) for (const id of f.members) occupied.add(id);
  const boxes = [...graph.nodes, ...graph.frames];
  let left = Infinity, right = -Infinity;
  for (const n of boxes) { left = Math.min(left, n.x); right = Math.max(right, n.x + n.width); }
  const step = Math.max(1, (right - left) / 256);
  const column = (x: number) => Math.floor((x - left) / step);
  const bottom = new Map<number, number>();
  for (const n of boxes) {
    for (let i = column(n.x); i <= column(n.x + n.width); i++)
      bottom.set(i, Math.max(bottom.get(i) ?? -Infinity, n.y + n.height));
  }
  const nodes = graph.nodes.map(n => {
    if (occupied.has(n.id) || !n.content || n.height >= 560 || !["note","source","qa","explanation"].includes(n.kind)) return n;
    for (let i = column(n.x); i <= column(n.x + n.width); i++)
      if (bottom.get(i)! > n.y + n.height) return n;
    const chars = Math.max(1, Math.floor((n.width - 22) / 14));
    const rows = textOf(n).slice(0, 4096).split(/\r\n?|\n/).reduce((total, line) => total + Math.max(1, Math.ceil(
      Array.from(line).reduce((width, c) => width + (c.charCodeAt(0) < 128 ? .6 : 1), 0) / chars)), 0);
    const height = Math.min(560, rows * 18 + 24);
    return height > n.height ? { ...n, height } : n;
  });
  return { ...graph, nodes };
}
