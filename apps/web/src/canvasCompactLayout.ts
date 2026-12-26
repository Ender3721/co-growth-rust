import type { CanvasNode } from "./types";
import { canvasCardWidth } from "./canvasCardLayout";
import { isDirectoryNode } from "./canvasDirectory";

export type CompactLayoutSnapshot = Record<string, { x: number; y: number }>;

export function snapshotCompactLayout(nodes: CanvasNode[]): CompactLayoutSnapshot {
  return Object.fromEntries(nodes.map(({ id, x, y }) => [id, { x, y }]));
}

export function restoreCompactLayout(nodes: CanvasNode[], snapshot: CompactLayoutSnapshot) {
  // Restore positions only: edits, new nodes and deletions made since compacting survive.
  return nodes.map(node => Object.prototype.hasOwnProperty.call(snapshot, node.id) ? { ...node, ...snapshot[node.id] } : node);
}

export function writeCompactLayout(canvasId: string, snapshot?: CompactLayoutSnapshot) {
  try {
    const key = `cg.canvas.compact-layout.v1.${canvasId}`;
    if (snapshot) localStorage.setItem(key, JSON.stringify(snapshot)); else localStorage.removeItem(key);
  } catch { /* Layout remains reversible in this open canvas if browser storage is full. */ }
}

export function readCompactLayout(canvasId: string, nodes: CanvasNode[]): CompactLayoutSnapshot | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`cg.canvas.compact-layout.v1.${canvasId}`) || "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const entries = Object.entries(value);
    if (!entries.length || entries.length > 10000 || entries.some(([, p]) => !p || typeof p !== "object" || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;
    const snapshot = Object.fromEntries(entries.map(([id, p]) => [id, { x: p.x, y: p.y }]));
    return nodes.some(node => Object.prototype.hasOwnProperty.call(snapshot, node.id) && (node.x !== snapshot[node.id].x || node.y !== snapshot[node.id].y)) ? snapshot : undefined;
  } catch { return; }
}

const COLUMN_GAP = 76;
const COLLAPSED_HEIGHT = 46;

function branchHeightReader(byId: Map<string, CanvasNode>, children: Map<string, string[]>) {
  const heights = new Map<string, number>();
  const heightOf = (id: string, visiting = new Set<string>()): number => {
    const node = byId.get(id);
    if (!node) return 0;
    if (heights.has(id)) return heights.get(id)!;
    const own = effectiveNodeHeight(node);
    if (visiting.has(id) || node.type === "folder" && node.directoryExpanded === false) return own;
    visiting.add(id);
    const descendants = children.get(id) || [];
    const height = Math.max(own, descendants.reduce((sum, child) => sum + heightOf(child, visiting) + 16, -16));
    visiting.delete(id); heights.set(id, height);
    return height;
  };
  return heightOf;
}

export function directoryChildPositions(parent: CanvasNode, children: CanvasNode[], nodes = children) {
  const byId = new Map(nodes.map(node => [node.id, node])), descendants = new Map<string, string[]>();
  for (const node of nodes) if (node.parentNodeId && isDirectoryNode(node)) descendants.set(node.parentNodeId, [...(descendants.get(node.parentNodeId) || []), node.id]);
  const branchHeight = branchHeightReader(byId, descendants);
  let y = Math.max(40, parent.y);
  return new Map([...children].sort((left, right) => left.y - right.y || left.x - right.x).map(child => {
    const position = { x: parent.x + canvasCardWidth(parent) + COLUMN_GAP, y };
    y += branchHeight(child.id) + 16;
    return [child.id, position];
  }));
}

export function alignDirectoryChildren(nodes: CanvasNode[], parentId: string) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const parent = byId.get(parentId);
  if (!parent || parent.type !== "folder") return nodes;
  const children = nodes.filter(node => node.parentNodeId === parentId && isDirectoryNode(node));
  const positions = directoryChildPositions(parent, children, nodes);
  const owners = new Map(children.map(node => [node.id, node.id]));
  const ownerOf = (node: CanvasNode) => {
    const path: string[] = [], seen = new Set<string>();
    let current: CanvasNode | undefined = node;
    while (current && !owners.has(current.id) && !seen.has(current.id)) {
      path.push(current.id); seen.add(current.id);
      current = byId.get(current.parentNodeId || "");
    }
    const owner = current ? owners.get(current.id) || "" : "";
    path.forEach(id => owners.set(id, owner));
    return owner;
  };
  return nodes.map(node => {
    const owner = byId.get(ownerOf(node));
    const target = owner && positions.get(owner.id);
    return owner && target ? { ...node, x: node.x + target.x - owner.x, y: node.y + target.y - owner.y } : node;
  });
}

export function alignDirectoryAncestors(nodes: CanvasNode[], parentId: string) {
  const byId = new Map(nodes.map(node => [node.id, node])), seen = new Set<string>();
  let parent = byId.get(parentId);
  while (parent?.type === "folder" && !seen.has(parent.id)) {
    seen.add(parent.id);
    nodes = alignDirectoryChildren(nodes, parent.id);
    parent = byId.get(parent.parentNodeId || "");
  }
  return nodes;
}

function effectiveNodeHeight(node: CanvasNode) {
  if (node.collapsed) return COLLAPSED_HEIGHT;
  if (node.height) return Math.max(160, node.height);
  if (node.type === "folder" || node.type === "file") return 180;
  return 240;
}
