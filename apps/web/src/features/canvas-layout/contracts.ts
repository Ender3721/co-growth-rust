import type { CanvasNode, CanvasEdge } from "../../types";
import type { CanvasCardLayout } from "../../canvasCardLayout";
import type { CompactLayoutSnapshot } from "../../canvasCompactLayout";

export type CanvasCardBounds = { x: number; y: number; width: number; height: number };
export type CanvasCardResize = { id: string; bounds: CanvasCardBounds; compact: boolean };
export type LayoutSnapshot = { compact?: CompactLayoutSnapshot; layouts: Record<string, CanvasCardLayout>; resize: CanvasCardResize | null };
export interface CanvasLayoutPorts {
  /** Read current document/permission; the module never owns the document. */
  read(): { nodes: CanvasNode[]; edges: CanvasEdge[]; canEdit: boolean; reading: boolean;
    blocked: ReadonlySet<string>; importing: boolean; pending: boolean; visible: ReadonlySet<string> };
  measured(): Map<string, { width?: number; height?: number }>;
  before(): void;
  after(): void;
  /** Synchronous document transaction, including dirty/edit activity. */
  commit(nodes: CanvasNode[]): void;
  update(id: string, patch: Partial<CanvasNode>): void;
  updateConcise(id: string, bounds: CanvasCardBounds): void;
  markEditing(): void;
  dismissMenu(): void;
  notice(message: string): void;
  error(message: string): void;
  storeCompact(value?: CompactLayoutSnapshot): void;
  fit(): void;
  /** Optional scheduler supports deterministic cancellation tests. */
  schedule?(action: () => void): () => void;
}
