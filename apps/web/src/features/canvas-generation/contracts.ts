import type { CanvasDraft, CanvasNode } from "../../types";
import type { CanvasGeneration } from "./snapshot";
import type { ContextItem } from "../../canvasObjects";
import type { ChatImage } from "../../chatImages";
import type { CanvasImageSelection } from "../../canvasImageText";
import type { ReconstructedConversation } from "../../canvasConversation";

export type Answer = { answer: string; expanded_explanation?: string; sources?: Array<{ title: string; url: string; provider?: string; snippet?: string | null; published_at?: string | null }> };
export type GenerationStatus = Readonly<{ pendingIds: ReadonlySet<string>; busyNodeId: string; activeCount: number }>;
export type TaskContext = { signal: AbortSignal; current(): boolean };
export interface GenerationPorts {
  canUseAi(): boolean;
  fastMode?(): import("@co-growth/contracts/question-sources").FastModeRequest;
  markFastAnswer?(node: CanvasNode): CanvasNode;
  validateEdit?(): Promise<boolean>;
  read(): CanvasDraft;
  updateNodes(update: (nodes: CanvasNode[]) => CanvasNode[]): void;
  dirty(): void;
  notice(message: string): void;
  error(message: string): void;
}
export interface GenerationTransport {
  stream(path: string, request: Record<string, unknown>, progress: (answer: Answer) => void, signal: AbortSignal): Promise<Answer>;
}
export interface GenerationOperations {
  available(): boolean;
  getSnapshot(): GenerationStatus;
  pending(): readonly Promise<unknown>[];
  run(nodeId: string, snapshot: CanvasGeneration): Promise<boolean>;
  stop(key: string): void;
  buffer(nodeId: string): void;
  running(key: string): boolean;
  preparing(key: string): boolean;
  prepare<T>(key: string, work: (context: TaskContext) => Promise<T>): Promise<T | undefined>;
  auxiliary(key: string, work: (context: TaskContext) => Promise<boolean>): Promise<boolean>;
  claimQuestion(nodeId: string): (() => void) | undefined;
}
export interface GenerationController extends GenerationOperations {
  activate(): void;
  dispose(): void;
  permissionsChanged(): void;
  subscribe(listener: () => void): () => void;
}
export interface GenerationOptions {
  isCurrent(): boolean;
  ports(): GenerationPorts;
  transport: GenerationTransport;
}
export type QuestionDraft = { position: { x: number; y: number }; context: ContextItem[] | null };
export interface GenerationActionPorts extends GenerationPorts {
  allowQuestion?(addsNode: boolean): boolean;
  htmlEmbedEnabled(): boolean;
  multiTurnEnabled?(): boolean;
  flushEditors(): void;
  collectionIds(): ReadonlyMap<string, string>;
  collecting(): boolean;
  appendChild(parentId: string, child: CanvasNode, label: string, focus?: boolean): void;
  question(): QuestionDraft | null;
  contextError(message: string): void;
  appendQuestion(node: CanvasNode, selectedContext: ContextItem[] | null): void;
  closeConversation(): void;
}
export interface GenerationActions {
  retry(nodeId: string, question?: string): Promise<boolean>;
  standalone(question: string, images?: ChatImage[]): Promise<void>;
  explain(nodeId: string, term: string, selectionY?: number, image?: CanvasImageSelection, field?: "body" | "title", onCreated?: (id: string) => void, selectionX?: number): Promise<void>;
  ask(nodeId: string, question: string, images?: ChatImage[], context?: ReconstructedConversation | { selectedText: string }): Promise<boolean>;
}
export interface GenerationHookOptions {
  canvasId: string; token: string; getToken(): string; canUseAi: boolean;
  ports: GenerationActionPorts;
  transport?: GenerationTransport;
}
