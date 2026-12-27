import type { CanvasDetail, CanvasDraft, CanvasNode } from "../../types";
import type { CompactLayoutSnapshot } from "../../canvasCompactLayout";

export type CanvasSaveReason = "manual" | "auto" | "exit";
export type CanvasCheckpoint = CanvasDraft & { revision: number; compactRestore?: CompactLayoutSnapshot };
export type CanvasPersistenceStatus = Readonly<{ dirty: boolean; saving: boolean }>;
export type CanvasPersistenceEnvironment = {
  manualOnly?:boolean;
  canEdit: boolean; collaborative: boolean; backgroundPending: boolean; version: number;
  busy: boolean; interacting: boolean; dragging: boolean;
};
/** All callbacks are synchronous except save and the pending task promises. */
export interface CanvasPersistencePorts {
  read(): CanvasDraft;
  compact(): CompactLayoutSnapshot | undefined;
  environment(): CanvasPersistenceEnvironment;
  pending(): { images: readonly Promise<unknown>[]; generations: readonly Promise<unknown>[] };
  apply(value: CanvasCheckpoint, reason: "undo" | "redo" | "saved" | "remote"): void;
  flush(commit: () => void): void;
  endEditing(): void;
  collections(nodes: CanvasNode[]): void;
  save?: (draft: CanvasDraft) => Promise<CanvasDetail | undefined>;
  backgroundSave?: (draft: CanvasDraft) => void;
  saved(canvasId: string): void;
  notice(message: string): void;
  error(message: string): void;
}
export interface CanvasPersistenceOperations {
  getSnapshot(): CanvasPersistenceStatus;
  checkpoint(): Readonly<CanvasCheckpoint>;
  setDirty(value: boolean): void;
  markEditing(): void;
  observeDraft(): void;
  commitHistory(): void;
  registerEditor(id: string, commit: (() => void) | null): void;
  flushEditors(): void;
  undo(): void;
  redo(): void;
  save(reason?: CanvasSaveReason): Promise<boolean>;
  flushBeforeExit(): Promise<boolean>;
  applyRemote(remote: CanvasDetail, acknowledged?: boolean): boolean;
  tick(): void;
  shouldWarnOnUnload(): boolean;
  isComposing(): boolean;
  interaction(kind: "pointer-down" | "pointer-up" | "composition-start" | "composition-end" | "draft" | "blur", pointerId?: number): void;
}
export interface CanvasPersistenceController extends CanvasPersistenceOperations {
  subscribe(listener: () => void): () => void;
  activate(): void;
  dispose(): void;
}
export interface CanvasPersistenceOptions {
  detail: CanvasDetail;
  initialCompact?: CompactLayoutSnapshot;
  isCurrent(): boolean;
  ports(): CanvasPersistencePorts;
  now?: () => number;
}
export interface CanvasPersistenceHookOptions {
  detail: CanvasDetail;
  collaborative: boolean;
  token: string;
  getToken(): string;
  draft: CanvasDraft;
  initialCompact?: CompactLayoutSnapshot;
  ports: CanvasPersistencePorts;
  contains(target: EventTarget | null): boolean;
  registerExit?: (handler: (() => Promise<boolean>) | null) => void;
  registerRemote?: (handler: ((detail: CanvasDetail, acknowledged?: boolean) => boolean) | null) => void;
}
