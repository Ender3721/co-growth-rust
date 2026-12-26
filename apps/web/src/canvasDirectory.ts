import type { CanvasNode } from "./types";
import { objectOf } from "./canvasObjects";

export const isDirectoryNode = (node: CanvasNode) => node.type === "folder" || node.type === "file";

/** A note attached to a folder belongs to the folder, not its child directory. */
export function directoryVisibleIds(nodes: CanvasNode[], expanded: (id: string) => boolean) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const visibility = new Map<string, boolean>(), visiting = new Set<string>();
  const visible = (node: CanvasNode): boolean => {
    const cached = visibility.get(node.id);
    if (cached !== undefined) return cached;
    if (visiting.has(node.id)) return false;
    visiting.add(node.id);
    const binding = objectOf(node)?.annotation;
    const parent = byId.get(binding?.sourceNodeId ?? node.parentNodeId ?? "");
    const result = !parent || (visible(parent) && (Boolean(binding) || parent.type !== "folder" || expanded(parent.id)));
    visiting.delete(node.id); visibility.set(node.id, result);
    return result;
  };
  return new Set(nodes.filter(visible).map(node => node.id));
}
