import type { CanvasNode } from "./types";
import { objectOf, objectMedia } from "./canvasObjects";

import { objectBounds } from "./features/canvas-surface/geometry";
export { objectBounds, resizeObjectGroup } from "./features/canvas-surface/geometry";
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
