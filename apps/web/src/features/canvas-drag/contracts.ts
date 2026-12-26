import type { Node, NodeChange } from "@xyflow/react";
import type { CanvasNode, CanvasEdge } from "../../types";
import type { CanvasConnectedGroup } from "../../canvasConnectedGroups";
import type { CanvasClipboard } from "../../canvasClipboard";
import type { CanvasSelectionApi } from "../canvas-selection/contracts";

export interface CanvasDragPorts<N extends Node> {
  read(): { canEdit: boolean; nodes: CanvasNode[]; edges: CanvasEdge[]; selection: CanvasSelectionApi;
    folded: Map<string, CanvasConnectedGroup>; foldedIds: Set<string>; connected: Map<string, CanvasConnectedGroup>; pending: ReadonlySet<string>; editingGroup?: string | null };
  flush(): void;
  history(): void;
  buffer(id: string): void;
  project(update: (nodes: N[]) => N[]): void;
  projectChanges(changes: NodeChange<N>[]): void;
  move(update: (nodes: CanvasNode[]) => CanvasNode[]): void;
  remove(ids: string[]): void;
  lookup(id: string): N | undefined;
  preview(nodes: CanvasNode[]): () => void;
  paste(value: CanvasClipboard, delta: { x: number; y: number }): void;
  notice(message: string): void;
  error(message: string): void;
}
