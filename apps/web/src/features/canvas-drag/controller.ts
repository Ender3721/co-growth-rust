import type { Node, NodeChange } from "@xyflow/react";
import { displayedNode, moveCanvasSelection } from "../../canvasPresentation";
import { selectCanvasClipboard, type CanvasClipboard } from "../../canvasClipboard";
import { t } from "../../i18n";
import type { CanvasDragPorts } from "./contracts";

export function createCanvasDrag<N extends Node>(ports: CanvasDragPorts<N>) {
  let active = false, epoch = 0;
  let duplicate: { value: CanvasClipboard; anchor: string; clear: () => void; cancelled: boolean; completed: boolean } | null = null;
  const allowed = () => active && ports.read().canEdit && ports.read().selection.active;
  const cancel = () => { if (duplicate) { duplicate.cancelled = true; duplicate.clear(); } };
  const guardedProject = (update: (nodes: N[]) => N[]) => { const version = epoch; ports.project(nodes => active && epoch === version ? update(nodes) : nodes); };
  return {
    activate() { active = true; },
    deactivate() { cancel(); duplicate = null; active = false; epoch++; },
    cancel,
    start(event: { altKey: boolean }, selected: N[], anchor?: string) {
      if (!allowed()) return;
      ports.history();
      const snapshot = ports.read();
      for (const node of selected) for (const id of snapshot.folded.get(node.id)?.nodeIds ?? snapshot.connected.get(node.id)?.nodeIds ?? [node.id]) ports.buffer(id);
      if (!event.altKey || duplicate && !duplicate.cancelled || !selected.length) return;
      ports.flush(); ports.history(); if (!allowed()) return;
      const latest = ports.read();
      if (selected.some(node => latest.pending.has(node.id))) { ports.notice(t("请等待卡片生成完成后再复制。")); return; }
      duplicate?.clear();
      const value = selectCanvasClipboard(latest.nodes, latest.edges, selected.map(node => node.id), latest.folded);
      duplicate = { value, anchor: anchor || selected[0].id, clear: ports.preview(value.nodes), cancelled: false, completed: false };
    },
    preview(selected: N[]) {
      if (!allowed() || duplicate) return;
      const latest = ports.read();
      const projected = moveCanvasSelection(latest.nodes, new Map(selected.map(node => [node.id, node.position])), latest.folded, latest.editingGroup);
      const positions = new Map(projected.map(node => [node.id, displayedNode(node)]));
      const explicit = new Set(selected.map(node => node.id));
      guardedProject(nodes => nodes.map(node => {
        const position = positions.get(node.id);
        return !position || explicit.has(node.id) || node.position.x === position.x && node.position.y === position.y ? node : { ...node, position: { x: position.x, y: position.y } };
      }));
    },
    finish(selected: N[]) {
      if (!active || !duplicate) return false;
      const drag = duplicate;
      if (drag.completed) return true;
      drag.completed = true; drag.clear();
      const source = drag.value.nodes.find(node => node.id === drag.anchor);
      const target = selected.find(node => node.id === drag.anchor) || ports.lookup(drag.anchor);
      guardedProject(nodes => nodes.map(node => {
        const original = ports.read().nodes.find(item => item.id === node.id);
        return original ? { ...node, position: { x: original.x, y: original.y }, dragging: false } : node;
      }));
      try {
        if (allowed() && !drag.cancelled && source && target) {
          const delta = { x: target.position.x - source.x, y: target.position.y - source.y };
          if (Math.hypot(delta.x, delta.y) > 1) ports.paste(drag.value, delta);
        }
      } catch (error) { if (active) ports.error((error as Error).message); }
      // React Flow can send node-stop and selection-stop in the same event.
      queueMicrotask(() => { if (duplicate === drag) duplicate = null; });
      return true;
    },
    changes(changes: NodeChange<N>[]) {
      if (!active || !ports.read().selection.active) return;
      const latest = ports.read();
      changes = changes.filter(change => !("id" in change && latest.foldedIds.has(change.id)) || change.type === "dimensions" || latest.folded.has(change.id));
      changes = latest.selection.applyChanges(changes);
      ports.projectChanges(latest.canEdit ? changes : changes.filter(change => change.type !== "remove"));
      if (!allowed()) return;
      const removed = changes.flatMap(change => change.type === "remove" ? [...(latest.folded.get(change.id)?.nodeIds ?? [change.id])] : []);
      if (removed.length) ports.remove(removed);
      const positions = changes.flatMap(change => change.type === "position" && change.position && change.dragging === false ? [[change.id, change.position] as const] : []);
      if (!positions.length || duplicate || !allowed()) return;
      const version = epoch;
      ports.move(nodes => allowed() && epoch === version ? moveCanvasSelection(nodes, new Map(positions), latest.folded, latest.editingGroup) : nodes);
    }
  };
}
