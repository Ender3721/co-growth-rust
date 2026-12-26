import type { CanvasNode } from "./types";
import { objectOf, objectMedia } from "./canvasObjects";

export function objectBounds(nodes: readonly CanvasNode[]) {
  const x = Math.min(...nodes.map(n => n.x)), y = Math.min(...nodes.map(n => n.y));
  return {x, y, width: Math.max(...nodes.map(n => n.x + (n.width || 24))) - x,
    height: Math.max(...nodes.map(n => n.y + (n.height || 24))) - y};
}
export function rotateObjects(nodes: readonly CanvasNode[], degrees: number): CanvasNode[] {
  const box = objectBounds(nodes), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  return nodes.map(node => {
    const object = objectOf(node); if (!object || node.locked) return node;
    const width = node.width || 24, height = node.height || 24, dx = node.x + width / 2 - cx, dy = node.y + height / 2 - cy;
    const rotation = (((object.rotation || 0) + degrees) % 360 + 360) % 360;
    return {...node, x: cx + dx * cos - dy * sin - width / 2, y: cy + dx * sin + dy * cos - height / 2,
      media: objectMedia(node, {...object, rotation})};
  });
}
export function resizeObjectGroup(nodes: readonly CanvasNode[], target: ReturnType<typeof objectBounds>): CanvasNode[] {
  const box = objectBounds(nodes), sx = target.width / box.width, sy = target.height / box.height;
  if (![sx, sy].every(value => Number.isFinite(value) && value > 0)) return [...nodes];
  return nodes.map(node => ({...node, x: target.x + (node.x-box.x)*sx, y: target.y + (node.y-box.y)*sy,
    width: Math.max(24, (node.width || 24)*sx), height: Math.max(24, (node.height || 24)*sy)}));
}
