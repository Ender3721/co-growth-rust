import { linkedActions } from "../linked-actions";
export { linkedGraphComponents, linkedGraphBranchIds, reparentLinkedGraph, type LinkedGraphReparentResult } from "../linked-actions";
import type { LinkedGraphEdge } from "../linked-data";

export type LinkedGraphPositionedNode = { id: string; x: number; y: number; width?: number; height?: number; round?: boolean };
export type LinkedGraphAttachmentOptions = { zoom?: number; thresholdPx?: number; parents?: Parents };
type Parents = ReturnType<typeof linkedActions.topology.parents>;

const DEFAULT_WIDTH = 225, DEFAULT_HEIGHT = 100;
const positive = (value: number | undefined, fallback: number) => value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
const screenZoom = (zoom?: number) => positive(zoom, 1);
const rect = (node: LinkedGraphPositionedNode) => ({ left: node.x, top: node.y, right: node.x + positive(node.width, DEFAULT_WIDTH), bottom: node.y + positive(node.height, DEFAULT_HEIGHT) });

/** Gap between the visible outlines, in graph coordinates. */
export function linkedGraphNodeDistance(a: LinkedGraphPositionedNode, b: LinkedGraphPositionedNode): number {
  const first = rect(a), second = rect(b);
  if (a.round || b.round) {
    const circle = a.round ? first : second, other = a.round ? second : first;
    const r = (circle.right - circle.left) / 2, x = circle.left + r, y = circle.top + r;
    if (a.round && b.round) {
      const s = (other.right - other.left) / 2;
      return Math.max(0, Math.hypot(x - other.left - s, y - other.top - s) - r - s);
    }
    return Math.max(0, Math.hypot(Math.max(other.left - x, x - other.right, 0), Math.max(other.top - y, y - other.bottom, 0)) - r);
  }
  return Math.hypot(Math.max(first.left - second.right, second.left - first.right, 0), Math.max(first.top - second.bottom, second.top - first.bottom, 0));
}

/** Find the closest eligible card using a constant screen-space snapping distance at every zoom. */
export function findLinkedGraphAttachment(nodes: LinkedGraphPositionedNode[], edges: LinkedGraphEdge[], draggedId: string, options: LinkedGraphAttachmentOptions = {}): { id: string; distancePx: number } | null {
  const dragged = nodes.find(node => node.id === draggedId);
  if (!dragged) return null;
  const {eligible} = options.parents ?? linkedActions.topology.parents(nodes, edges, draggedId);
  const zoom = screenZoom(options.zoom), threshold = Math.max(0, options.thresholdPx ?? 64);
  let best: { id: string; distancePx: number; centerDistance: number } | null = null;
  const draggedRect = rect(dragged);
  for (const candidate of nodes) {
    if (!eligible.has(candidate.id)) continue;
    const distancePx = linkedGraphNodeDistance(dragged, candidate) * zoom;
    if (distancePx > threshold) continue;
    const candidateRect = rect(candidate);
    const centerDistance = Math.hypot((draggedRect.left + draggedRect.right - candidateRect.left - candidateRect.right) / 2, (draggedRect.top + draggedRect.bottom - candidateRect.top - candidateRect.bottom) / 2);
    if (!best || distancePx < best.distancePx || (distancePx === best.distancePx && (centerDistance < best.centerDistance || (centerDistance === best.centerDistance && candidate.id < best.id)))) best = { id: candidate.id, distancePx, centerDistance };
  }
  return best ? { id: best.id, distancePx: best.distancePx } : null;
}

/** Translate a branch from its drag-start positions, preserving all node metadata. */
export function moveLinkedGraphBranch<T extends LinkedGraphPositionedNode>(nodes: T[], branchIds: string[], delta: { x: number; y: number }): T[] {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y) || (!delta.x && !delta.y)) return nodes;
  const ids = new Set(branchIds);
  return nodes.map(node => ids.has(node.id) ? { ...node, x: node.x + delta.x, y: node.y + delta.y } : node);
}

/** Small layout adjustments do not detach a card, even when the starting parent gap is large. */
export function shouldDetachLinkedGraphDrag(startNodes: LinkedGraphPositionedNode[], currentNodes: LinkedGraphPositionedNode[], edges: LinkedGraphEdge[], nodeId: string, options: { zoom?: number; parents?: Parents; movementPx?: number; increasePx?: number; farGapPx?: number } = {}): boolean {
  const start = startNodes.find(node => node.id === nodeId), current = currentNodes.find(node => node.id === nodeId);
  if (!start || !current) return false;
  const zoom = screenZoom(options.zoom), movement = Math.hypot(current.x - start.x, current.y - start.y) * zoom;
  if (movement < (options.movementPx ?? 80)) return false;
  const {automaticDetach} = options.parents ?? linkedActions.topology.parents(startNodes,edges,nodeId);
  if (!automaticDetach) return false;
  const parents = [automaticDetach];
  const distances = parents.map(id => {
    const startParent = startNodes.find(node => node.id === id), currentParent = currentNodes.find(node => node.id === id);
    return startParent && currentParent ? { start: linkedGraphNodeDistance(start, startParent) * zoom, current: linkedGraphNodeDistance(current, currentParent) * zoom } : null;
  }).filter((value): value is { start: number; current: number } => value !== null);
  if (!distances.length) return false;
  return distances.every(distance => distance.current - distance.start >= (options.increasePx ?? 80) || (distance.current > (options.farGapPx ?? 160) && distance.current > distance.start));
}
