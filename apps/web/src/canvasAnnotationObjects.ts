import { CANVAS_NODE_LIMIT, type CanvasNode } from "./types";
import { annotationMedia, annotationsOf, createObject, defaultObjectStyle, objectMedia, objectOf, type TextAnnotation } from "./canvasObjects";

type Bounds = { x: number; y: number; width: number; height: number };
const GAP = 32;

function bounds(node: CanvasNode): Bounds {
  return {
    x: node.x, y: node.y,
    width: node.width ?? 320,
    height: node.collapsed ? 46 : node.height ?? (node.type === "folder" || node.type === "file" ? 180 : 240)
  };
}

function overlaps(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width + GAP && a.x + a.width + GAP > b.x
    && a.y < b.y + b.height + GAP && a.y + a.height + GAP > b.y;
}

/** anchorY is the text selection's offset within the source card. */
export function createAnnotationObject(source: CanvasNode, annotation: TextAnnotation, nodes: CanvasNode[], anchorY?: number): CanvasNode {
  const card = bounds(source), width = 260;
  const lines = annotation.note.split("\n").reduce((total, line) => {
    const units = Array.from(line).reduce((sum, character) => sum + (/^[\u0000-\u024f]$/u.test(character) ? .55 : 1), 0);
    return total + Math.max(1, Math.ceil(units / 13));
  }, 0);
  const height = Math.min(420, Math.max(44, lines * 26 + 16));
  const centerY = card.y + Math.max(0, Math.min(card.height, anchorY ?? card.height / 2));
  const occupied = [...nodes.filter(node => node.id !== source.id).map(bounds), card];
  const candidates: Bounds[] = [];
  for (let row = 0; row < 12; row++) {
    for (const direction of row ? [1, -1] : [0]) {
      const y = centerY - height / 2 + row * (height + GAP) * direction;
      candidates.push({ x: card.x + card.width + GAP, y, width, height });
      candidates.push({ x: card.x - width - GAP, y, width, height });
    }
    for (const direction of row ? [1, -1] : [0]) {
      const x = card.x + card.width / 2 - width / 2 + row * (width + GAP) * direction;
      candidates.push({ x, y: card.y - height - GAP, width, height });
      candidates.push({ x, y: card.y + card.height + GAP, width, height });
    }
  }
  const distance = (candidate: Bounds) => Math.hypot(candidate.x + width / 2 - card.x - card.width / 2, candidate.y + height / 2 - centerY);
  candidates.sort((a, b) => distance(a) - distance(b));
  const place = candidates.find(candidate => occupied.every(other => !overlaps(candidate, other)))
    ?? { x: occupied.reduce((right, other) => Math.max(right, other.x + other.width), card.x + card.width) + GAP, y: centerY - height / 2, width, height };
  const node = createObject("text", [[place.x, place.y], [place.x + width, place.y + height]], {
    ...defaultObjectStyle, fontSize: 18, color: "#256b5b", fill: "transparent"
  });
  const object = objectOf(node)!;
  return {
    ...node, height, title: "文字标注", content: annotation.note, parentNodeId: source.id,
    media: objectMedia(node, { ...object, viewHeight: height, annotation: { sourceNodeId: source.id, annotationId: annotation.id, ai: annotation.ai } })
  };
}

export function migrateAnnotationObjects(nodes: CanvasNode[]): CanvasNode[] {
  if (nodes.length >= CANVAS_NODE_LIMIT) return nodes;
  const bound = new Set(nodes.flatMap(node => {
    const binding = objectOf(node)?.annotation;
    return binding ? [JSON.stringify([binding.sourceNodeId, binding.annotationId])] : [];
  }));
  let next = nodes;
  for (const source of nodes) {
    for (const annotation of annotationsOf(source)) {
      if (next.length >= CANVAS_NODE_LIMIT) return next;
      const key = JSON.stringify([source.id, annotation.id]);
      if (!annotation.note.trim() || bound.has(key)) continue;
      if (next === nodes) next = [...nodes];
      next.push(createAnnotationObject(source, annotation, next));
      bound.add(key);
    }
  }
  return next;
}

export function moveBoundAnnotations(before: CanvasNode[], after: CanvasNode[], explicitlyMovedIds: Iterable<string> = []): CanvasNode[] {
  const previous = new Map(before.map(node => [node.id, node]));
  const current = new Map(after.map(node => [node.id, node]));
  const explicitlyMoved = new Set(explicitlyMovedIds);
  let changed = false;
  const next = after.map(node => {
    const binding = objectOf(node)?.annotation, old = previous.get(node.id);
    if (!binding || !old || explicitlyMoved.has(node.id) || old.x !== node.x || old.y !== node.y) return node;
    const source = current.get(binding.sourceNodeId), oldSource = previous.get(binding.sourceNodeId);
    if (!source || !oldSource) return node;
    const dx = source.x - oldSource.x, dy = source.y - oldSource.y;
    if (!dx && !dy) return node;
    changed = true;
    return { ...node, x: node.x + dx, y: node.y + dy };
  });
  return changed ? next : after;
}

export function syncAnnotationNote(nodes: CanvasNode[], objectId: string, content: string): CanvasNode[] {
  const binding = objectOf(nodes.find(node => node.id === objectId))?.annotation;
  if (!binding) return nodes;
  const source = nodes.find(node => node.id === binding.sourceNodeId);
  const edited = source && annotationsOf(source).some(mark => mark.id === binding.annotationId && mark.note !== content);
  let changed = false;
  const next = nodes.map(node => {
    if (node.id === objectId && edited && binding.ai) {
      changed = true;
      return { ...node, content, media: objectMedia(node, { ...objectOf(node)!, annotation: { ...binding, ai: undefined } }) };
    }
    if (node.id === objectId && node.content !== content) {
      changed = true;
      return { ...node, content };
    }
    if (node.id !== binding.sourceNodeId) return node;
    const annotations = annotationsOf(node);
    if (!annotations.some(annotation => annotation.id === binding.annotationId && annotation.note !== content)) return node;
    changed = true;
    return { ...node, media: annotationMedia(node, annotations.map(annotation => annotation.id === binding.annotationId ? { ...annotation, note: content, ai: undefined } : annotation)) };
  });
  return changed ? next : nodes;
}

/** Pass the nodes before deletion so the removed objects' bindings remain available. */
export function detachDeletedAnnotations(nodes: CanvasNode[], removedIds: string[]): CanvasNode[] {
  if (!removedIds.length) return nodes;
  const removed = new Set(removedIds);
  const cleared = new Map<string, Set<string>>();
  for (const node of nodes) {
    const binding = objectOf(node)?.annotation;
    if (!binding) continue;
    if (removed.has(binding.sourceNodeId)) removed.add(node.id);
    if (!removed.has(node.id)) continue;
    const ids = cleared.get(binding.sourceNodeId) ?? new Set<string>();
    ids.add(binding.annotationId);
    cleared.set(binding.sourceNodeId, ids);
  }
  return nodes.filter(node => !removed.has(node.id)).map(node => {
    const ids = cleared.get(node.id);
    if (!ids) return node;
    const annotations = annotationsOf(node);
    return { ...node, media: annotationMedia(node, annotations.map(annotation => ids.has(annotation.id) ? { ...annotation, note: "" } : annotation)) };
  });
}
