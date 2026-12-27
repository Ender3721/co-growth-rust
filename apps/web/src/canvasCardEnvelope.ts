import { envelopeGeometry } from "./features/canvas-surface/geometry";
import type { Node, Rect } from "@xyflow/react";
import { createObject, defaultObjectStyle, envelopeBinding, objectMedia, objectOf, type CardEnvelopeBinding } from "./canvasObjects";
import { deleteCanvasNodes } from "./canvasDeletion";
import { canvasLayer } from "./canvasLayers";
import type { CanvasDraft, CanvasNode } from "./types";
import { t } from "./i18n";

export type CardEnvelopeShape = CardEnvelopeBinding["shape"];
type EnvelopeMember = { id: string; bounds: Rect };

function fitEnvelope(node: CanvasNode, shape: CardEnvelopeShape, bounds: Rect[]): CanvasNode {
  const object = objectOf(node)!;
  const inset = object.envelope?.padding;
  const padding = typeof inset === "number" && Number.isFinite(inset) && inset >= 0 && inset <= 1024
    ? { x: inset, top: inset, bottom: inset } : undefined;
  const { left, top, width, height, points } = envelopeGeometry(bounds, shape, padding);
  if (node.x === left && node.y === top && node.width === width && node.height === height
    && object.viewWidth === width && object.viewHeight === height && points.length === object.points.length
    && points.every(([x, y], i) => object.points[i][0] === x && object.points[i][1] === y)) return node;
  return { ...node, x: left, y: top, width, height, media: objectMedia(node, { ...object, viewWidth: width, viewHeight: height, points }) };
}

// The graph schema limits stored node dimensions. A linked outline can span
// more after a drag; its full geometry and its member IDs still round-trip.
function storable(node: CanvasNode): CanvasNode {
  return node.width! > 5000 || node.height! > 50000
    ? { ...node, width: Math.min(5000, node.width!), height: Math.min(50000, node.height!) } : node;
}

export function createCardEnvelope(shape: CardEnvelopeShape, members: EnvelopeMember[], existing?: CanvasNode) {
  if (members.length < 2 || members.some(({ bounds: r }) => ![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width <= 0 || r.height <= 0)) {
    throw new Error(t("请先选中至少两张已显示的卡片"));
  }
  const node = existing ?? createObject("envelope", [[0, 0]], defaultObjectStyle);
  const object = objectOf(node)!;
  const envelope = { shape, memberIds: members.map(member => member.id) };
  const linked = { ...node, title: t(shape === "rectangle" ? "矩形包络" : "沿卡片外缘"),
    media: objectMedia(node, { ...object, envelope, rotation: 0 }) };
  return storable(fitEnvelope(linked, shape, members.map(member => member.bounds)));
}

/** One outline per exact set of selected cards, independent of selection order. */
export function applyCardEnvelope(graph: Pick<CanvasDraft, "nodes" | "edges">, shape: CardEnvelopeShape, members: EnvelopeMember[], legacyId?: string) {
  const ids = new Set(members.map(member => member.id));
  const matches = graph.nodes.filter(node => {
    const object = objectOf(node), binding = envelopeBinding(object);
    if (!binding) return node.id === legacyId && object?.kind === "envelope";
    return binding.memberIds.every(id => ids.has(id)) && new Set(binding.memberIds).size === ids.size;
  });
  const current = matches.find(node => node.id === legacyId) ?? matches[0];
  if (!current) {
    const node = createCardEnvelope(shape, members);
    const layer = Math.min(0, ...graph.nodes.map(canvasLayer)) - 1;
    const added = { ...node, media: objectMedia(node, { ...objectOf(node)!, layer }) };
    return { nodes: [...graph.nodes, added], edges: graph.edges, envelopeId: added.id };
  }

  const sameShape = envelopeBinding(objectOf(current))?.shape === shape;
  if (sameShape && matches.length === 1) return { ...graph, envelopeId: current.id };
  if (matches.some(node => node.locked)) throw new Error(t("请先解锁这组卡片的包络，再更换样式。"));
  const updated = sameShape ? current : createCardEnvelope(shape, members, current);
  let base = graph;
  if (matches.length > 1) {
    // Older canvases may contain stacked outlines. Keep external connections
    // on the surviving outline and discard links internal to the merged set.
    const duplicates = new Set(matches.filter(node => node.id !== current.id).map(node => node.id));
    const edges = graph.edges.flatMap(edge => {
      const source = duplicates.has(edge.source) ? current.id : edge.source;
      const target = duplicates.has(edge.target) ? current.id : edge.target;
      if (source === edge.source && target === edge.target) return [edge];
      return source === target ? [] : [{ ...edge, source, target }];
    });
    base = deleteCanvasNodes(graph.nodes, edges, duplicates);
  }
  return { nodes: base.nodes.map(node => node.id === current.id ? updated : node), edges: base.edges, envelopeId: current.id };
}

type CardFlowNode = Node<{ node: CanvasNode; resizing?: boolean; outlineTitle?: Rect }>;

function measuredRect(node: CardFlowNode): Rect | undefined {
  const width = node.measured?.width, height = node.measured?.height;
  if (!width || !height) return undefined;
  const [ox, oy] = node.origin ?? [0, 0];
  return { x: node.position.x - ox * width, y: node.position.y - oy * height, width, height };
}

/** Derive the displayed outline from the same measured nodes React Flow moves
 * and resizes. View changes and pointer previews never write document history. */
export function projectCardEnvelopes<N extends CardFlowNode>(nodes: N[]): N[] {
  // Keep labels in view coordinates. Nested and intersecting outlines often
  // share a top edge, so try the rest of that edge before moving up a row.
  const titles: Rect[] = [];
  let obstacles: Rect[] | undefined;
  let byId: Map<string, N> | undefined;
  let result: N[] | undefined;
  nodes.forEach((node, i) => {
    const binding = envelopeBinding(objectOf(node.data.node));
    if (!binding || node.hidden) return;
    const members = byId ??= new Map(nodes.map(n => [n.id, n]));
    const visible = binding.memberIds.map(id => members.get(id)).filter((n): n is N => !!n && !n.hidden && !objectOf(n.data.node));
    let next = node;
    if (!visible.length) next = { ...node, hidden: true };
    else {
      const bounds = visible.map(measuredRect);
      if (!bounds.every((r): r is Rect => !!r)) return;
      const fitted = fitEnvelope(node.data.node, binding.shape, bounds);
      if (fitted !== node.data.node || node.position.x !== fitted.x || node.position.y !== fitted.y
        || node.style?.width !== fitted.width || node.style?.height !== fitted.height) {
        next = { ...node, data: { ...node.data, node: fitted }, position: { x: fitted.x, y: fitted.y },
          width: fitted.width, height: fitted.height,
          style: { ...node.style, width: fitted.width, height: fitted.height } };
      }
    }
    if (!next.hidden) {
      const fitted = next.data.node, shape = objectOf(fitted)!;
      const width = Math.min(240, Math.max(80, fitted.title.length * 14 + 24));
      const height = 25, top = fitted.y - height - 3;
      const start = shape.points.reduce((best,[x,y]) => y < 1 ? Math.min(x,best) : best, shape.viewWidth);
      const clamp = (x:number) => Math.max(6, Math.min(shape.viewWidth - width - 6, x));
      const offsets = [clamp(start + 6), clamp(start - width - 10), clamp(start + width + 14), 6, clamp(shape.viewWidth)];
      const cards = obstacles ??= nodes.filter(n => !n.hidden && !objectOf(n.data.node)).map(measuredRect).filter((r): r is Rect => !!r);
      let x = fitted.x + offsets[0], y = top;
      const overlaps = (rect:Rect) => x < rect.x + rect.width + 4 && x + width + 4 > rect.x &&
        y < rect.y + rect.height + 2 && y + height + 2 > rect.y;
      search: for (let row = 0; row < 8; row++) {
        y = top - row * (height + 4);
        for (const offset of offsets) {
          x = fitted.x + offset;
          if (!titles.some(overlaps) && !cards.some(overlaps)) break search;
        }
      }
      titles.push({x,y,width,height});
      const outlineTitle = {x: x - fitted.x, y: y - fitted.y, width, height};
      next = { ...next, data: { ...next.data, outlineTitle } };
    }
    if (next !== node) { result ??= nodes.slice(); result[i] = next; }
  });
  return result ?? nodes;
}

/** Capture the displayed geometry for previews, exports and standalone copies.
 * Keep membership and styles from the submitted document, including newer edits. */
export function snapshotCardEnvelopes(nodes: CanvasNode[], lookup: (id: string) => CardFlowNode | undefined): CanvasNode[] {
  let result: CanvasNode[] | undefined;
  nodes.forEach((node, index) => {
    const object = objectOf(node), binding = envelopeBinding(object);
    if (!binding || !object) return;
    const projected = lookup(node.id);
    const shown = projected?.data.node, shape = objectOf(shown);
    if (projected?.hidden || !shown || shown === node || !shape || shape.envelope !== binding) return;
    // A partial view or an unfinished pointer gesture is presentation state.
    if (binding.memberIds.some(id => {
      const card = lookup(id);
      return !card || card.hidden || card.dragging || card.data.resizing || card.type === "connectedGroup";
    })) return;
    const next = storable({ ...node, x: shown.x, y: shown.y, width: shown.width, height: shown.height,
      media: objectMedia(node, { ...object, points: shape.points, viewWidth: shape.viewWidth, viewHeight: shape.viewHeight }) });
    result ??= nodes.slice(); result[index] = next;
  });
  return result ?? nodes;
}
