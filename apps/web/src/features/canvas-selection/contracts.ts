/** Expansion returns every selectable group member, including the input IDs. */
export type ExpandCanvasSelection = (ids: readonly string[]) => readonly string[];

export interface CanvasSelectionOptions {
  /** Canvas and session identity. Returning to an earlier key creates a fresh owner. */
  scopeKey: string;
  expandGroup: ExpandCanvasSelection;
}

/** Structural input keeps this module independent of React Flow and its node data. */
export interface CanvasSelectionChange {
  type: "select";
  id: string;
  selected: boolean;
}

export interface CanvasSelectionApi {
  /** Frozen, current snapshot; synchronous operations never depend on an earlier render. */
  readonly ids: readonly string[];
  /** Allows DOM adapters to suppress external effects after their owner ends. */
  readonly active: boolean;
  replace(ids: Iterable<string>): readonly string[];
  remove(ids: Iterable<string>): readonly string[];
  retain(ids: Iterable<string>): readonly string[];
  /** Also clears the pointer baseline and ends an additive gesture. */
  clear(): readonly string[];
  selectGroup(ids: Iterable<string>): readonly string[];
  beginPointer(options: { additive: boolean }): void;
  toggleFromPointer(id: string): readonly string[];
  wasOnlyBeforePointer(id: string): boolean;
  /** True means the caller should clear its rendered selection for a fresh marquee. */
  startMarquee(): boolean;
  endGesture(): void;
  /** Non-select changes retain their objects, fields and ordering. */
  applyChanges<T extends { type: string }>(changes: readonly T[]): T[];
}

export interface CanvasSelectionBindingsOptions {
  selection: CanvasSelectionApi;
  /** Updates only React Flow's selected flags; selection remains owned here. */
  project: (ids: readonly string[]) => void;
  focus: () => void;
  dismissMenu: () => void;
  drawing: boolean;
}

export interface CanvasSelectionBindings {
  onPointerDown(event: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "target">): void;
  onNodeClick(event: Pick<MouseEvent, "detail" | "ctrlKey" | "metaKey" | "shiftKey" | "target">, node: { id: string }): void;
  onSelectionStart(): void;
  onSelectionEnd(): void;
  onPointerCancel(): void;
}

export interface CanvasSelectionController {
  readonly api: CanvasSelectionApi;
  getSnapshot(): readonly string[];
  subscribe(listener: () => void): () => void;
  /** Lifecycle only; the hook never reactivates a controller belonging to an old scope. */
  activate(): void;
  deactivate(): void;
}
