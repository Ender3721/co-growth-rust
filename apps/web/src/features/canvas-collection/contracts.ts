import type { CanvasCardCreateInput, CanvasCollectionStatusResponse, CardEditorCreateResponse } from "@co-growth/contracts/card-editor";
import type { CanvasDetail, CanvasDraft, CanvasNode } from "../../types";

export interface CanvasCollectionTransport {
  read(canvasId: string, signal: AbortSignal): Promise<CanvasCollectionStatusResponse>;
  create(input: CanvasCardCreateInput): Promise<CardEditorCreateResponse>;
}

/** Canvas content, persistence and history stay with the caller. */
export interface CanvasCollectionPorts {
  capture(): CanvasDraft & { persistedNodeIds: readonly string[]; blocked: boolean };
  save?: (draft: CanvasDraft) => Promise<CanvasDetail | undefined>;
  applySaved(saved: CanvasDetail): void;
  applyCollected(nodeId: string, cardId: string): void;
  notice(message: string): void;
  error(message: string): void;
  collected(nodeId: string, cardId: string): void;
  label(type: CanvasNode["type"]): string;
}

export interface CanvasCollectionSnapshot {
  readonly cardIds: ReadonlyMap<string, string>;
  readonly collectingNodeId: string;
}

export interface CanvasCollectionOperations {
  getSnapshot(): CanvasCollectionSnapshot;
  /** Replace the projection after the canvas owner accepts a remote snapshot. */
  replaceFromNodes(nodes: readonly CanvasNode[]): void;
  /** Reads coalesce; force discards a pre-write snapshot and queues one fresh read. */
  refresh(force?: boolean): Promise<void>;
  /** Duplicate/blocked/stale operations are no-ops; failures go to the error port. */
  collect(nodeId: string): Promise<void>;
}

export interface CanvasCollectionController extends CanvasCollectionOperations {
  subscribe(listener: () => void): () => void;
  activate(): void;
  /** Aborts reads and ignores late writes; does not undo server-side persistence. */
  dispose(): void;
}

export interface CanvasCollectionControllerOptions {
  canvasId: string;
  token: string;
  initialNodes: readonly CanvasNode[];
  isCurrent(): boolean;
  ports(): CanvasCollectionPorts;
  transport: CanvasCollectionTransport;
}

export interface CanvasCollectionOptions {
  canvasId: string;
  token: string;
  initialNodes: readonly CanvasNode[];
  ports: CanvasCollectionPorts;
  transport?: CanvasCollectionTransport;
  /** Defaults to the live browser session; injection keeps fixtures independent. */
  getToken?: () => string;
}

export type CanvasCollectionApi = CanvasCollectionSnapshot & CanvasCollectionOperations;
