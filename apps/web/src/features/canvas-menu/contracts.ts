import type { CanvasNode, CanvasEdge } from "../../types";
import type { CanvasConnectedGroup } from "../../canvasConnectedGroups";
import type { CanvasTextSelection } from "../../canvasTextSelection";
import type { ArrangementAction } from "../../canvasArrangement";
import type { RelationAction } from "../../graphRelation";

export type CanvasMenuTarget = { clientX: number; clientY: number; flowX: number; flowY: number; nodeIds?: string[];
  selection?: CanvasTextSelection & { sourceContent: string }; groupId?: string; groupOnly?: boolean; edgeId?: string };
export type CardMenuAction = "media" | "question" | "sketch" | "html" | "maximize" | { selectedText: string };
export type CanvasMenuSnapshot = { target: CanvasMenuTarget | null; annotationColor: string; annotationNote: string | null };
export type MenuNode = { id: string; position: { x: number; y: number }; data: { node: CanvasNode; generating: boolean; foldedGroup?: CanvasConnectedGroup } };
export type MenuEvent = Pick<MouseEvent, "target" | "clientX" | "clientY" | "preventDefault" | "stopPropagation">;
export interface CanvasMenuPorts {
  read(): { canEdit: boolean; reading: boolean; selected: readonly string[]; nodes: CanvasNode[]; groups: Map<string, CanvasConnectedGroup> };
  position(point: { x: number; y: number }): { x: number; y: number } | undefined;
  lookup(id: string): MenuNode | undefined;
  select(ids: string[]): void;
  flush(): void;
  focus(): void;
  editBody(id: string): void;
  expand(id: string): void;
  quickCreate(event: MenuEvent): void;
}
export interface CanvasMenuView {
  canExplain?:boolean;
  explanation?:"available"|"offline"|"hidden";
  enabled?:(name:string)=>boolean;
  agentRecipients?: {identity:NonNullable<CanvasNode["agentRecipient"]>;label:string}[];
  nodes: CanvasNode[]; edges: CanvasEdge[]; canEdit: boolean; canUseAi: boolean; loggedIn: boolean;
  folded: Map<string, CanvasConnectedGroup>; foldedIds: Set<string>; pending: ReadonlySet<string>; htmlPending: ReadonlySet<string>;
  conciseBusy: boolean; collectingGroup: string | null; importingStructure: boolean; busyNodeId: string;
  collectionCardIds: ReadonlyMap<string, string>; duplicateShortcut: string;
}
/** Business actions are ports. The menu may select/show/dismiss, never mutate document state. */
export interface CanvasMenuActions {
  addressCard?(id:string|null,recipient:NonNullable<CanvasNode["agentRecipient"]>|null,point:{x:number;y:number}):void;
  dismiss(): void;
  readerClipboard?: { canReplace: boolean; run(action: "copy" | "cut" | "paste", pastedText?: string, pastedHtml?: string): void };
  changeEdge(id: string, action: RelationAction): void;
  annotationColor(value: string): void; annotationNote(value: string): void;
  annotate(note: string): void; removeAnnotation(): void; explain(): void; selectionContext(): void;
  reconstruct(ids?: string[], options?: { includeFolded?: boolean }): void; simplify(ids: string[]): void;
  groupTitle(group: CanvasConnectedGroup): string; fold(ids: string | string[]): void; expand(id: string): void; collectGroup(id: string): void;
  remove(ids: string[]): void; addContext(ids: string[]): void; inspect(id: string): void; editObject(id: string): void;
  groupObjects(ids: string[], ungroup: boolean): void; object(action: "duplicate" | "delete" | "front" | "back" | "lock", ids?: string[]): void;
  copy(ids: string[]): void; copyImage(ids: string[]): void;
  createAt(kind: "card" | "file" | "conversation" | "question", point: { x: number; y: number }): void;
  arrange(action: ArrangementAction): void;
  importDirectory(id: string): void; compactDirectory(id: string): void; readFile(id: string): void;
  canReadFile(node: CanvasNode): boolean;
  requestTitle(id: string): void; editBody(id: string): void; attachment(id: string): void;
  card(id: string, action: CardMenuAction): void; collectCard(id: string): void;
  toggleDirectory(id: string): void; directoryExpanded(id: string): boolean;
  collapseCards(ids: string[], collapsed: boolean): void;
}
