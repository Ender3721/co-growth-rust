import type { StudyGrade } from "@co-growth/contracts/study";
export type User = {
  id: string;
  email: string;
  display_name: string;
  user_tier: "free" | "pro" | "developer";
  email_verified?: boolean;
  email_verification_required?: boolean;
  email_verification_enabled?: boolean;
};

export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export type Workspace = {
  shared_personal?: boolean;
  id: string;
  name: string;
  type: "personal" | "organization";
  description?: string | null;
  avatar_url?: string | null;
  role: WorkspaceRole;
  member_count: number;
  plan_id: string;
  created_at?: string;
  updated_at?: string;
};

export type WorkspaceRemovalResponse = { ok: boolean; preserved_personal_cards?: boolean };

export type WorkspaceMember = {
  id: string;
  display_name: string;
  email: string;
  role: WorkspaceRole;
  status: "active" | "suspended";
  joined_at: string;
};

export type WorkspaceCard = {
  is_shared?: boolean | number;
  id: string;
  title: string;
  card_type: string;
  summary?: string;
  permission: "view" | "edit" | "manage";
  source: "owner" | "canvas" | "manual";
  owner_id: string;
  owner_name: string;
  updated_at: string;
};

export type SubscriptionPlan = {
  id: string;
  name: string;
  price_monthly: number | null;
  price_once?: number | null;
  billing_type?: "recurring" | "lifetime";
  purchase_available?: boolean;
  available_billing_periods?: readonly ("monthly" | "yearly" | "lifetime")[];
  description: string;
  highlighted: boolean;
  features: readonly string[];
};

export type AiProvider = {
  id: string;
  label: string;
  default_base_url: string;
  model_hint: string;
};

export type AiConnection = {
  id: string;
  name: string;
  mode: "byok" | "self_hosted";
  provider: string;
  base_url?: string | null;
  key_fingerprint?: string | null;
  status: "pending" | "active" | "invalid" | "disabled";
  is_default: boolean;
  models: Array<{ model_key: string; display_name: string; enabled: boolean }>;
  created_at: string;
  updated_at: string;
};

export type Card = {
  privacy_locked?: boolean;
  privacy_can_manage?: boolean;
  media?: CanvasMedia[];
  id: string;
  owner_id?: string;
  owner_name?: string;
  workspace_permission?: "view" | "edit" | "manage";
  workspace_source?: "owner" | "canvas" | "manual";
  title: string;
  original_text: string;
  ai_answer: string;
  expanded_explanation?: string;
  sources?: WebSearchSource[];
  source_title?: string;
  source_url?: string;
  source_type: string;
  ai_tags: string[];
  difficulty_level: string;
  card_type: string;
  summary: string;
  content: string;
  personal_understanding: string;
  tags: string[];
  relations: unknown[];
  source: { type: string; url?: string | null; title?: string | null; reference?: string | null };
  profile_data?: Record<string, unknown>;
  metadata_pending?: boolean;
  knowledge_mastery: number;
  study_enabled: boolean;
  version: number;
  deleted_at?: string | null;
  collected_at: string;
  updated_at: string;
  canvas_count: number;
  canvas_ids: string[];
  total_attempts: number;
  latest_grade?: StudyGrade;
  last_studied_at?: string;
  next_review_at?: string;
};

export type CardPack = {
  id: string;
  name: string;
  card_type: "knowledge" | "engineering";
  card_count: number;
  card_ids: string[];
  created_at: string;
  updated_at: string;
};

export type { StudyGrade, StudyEvaluation } from "@co-growth/contracts/study";


export type PageCapture = {
  capture_id: string;
  selected_text: string;
  context_snippet: string;
  context_method: string;
  ai_answer: string;
  expanded_explanation?: string;
  suggested_tags: string[];
  sources?: WebSearchSource[];
  card_id?: string;
  created_at: string;
};

export type WebSearchSource = {
  provider?: string;
  title: string;
  url: string;
  snippet?: string;
  published_at?: string | null;
};

export type PageContext = {
  source_url: string;
  source_title: string;
  count: number;
  latest_at: string;
  captures: PageCapture[];
};

export type PageSummary = Pick<PageContext, "source_url" | "source_title" | "count" | "latest_at">;

export type CanvasSummary = {
  id: string;
  title: string;
  kernel_type?: "unified";
  display_category?: import("./canvasCategory").CanvasDisplayCategory;
  canvas_type: "content_summary" | "knowledge_discovery" | "engineering_project";
  team_id?: string;
  team_name?: string;
  team_type?: "personal" | "organization";
  permission?: WorkspaceRole;
  node_count: number;
  updated_at: string;
  preview_nodes: Array<{
    drawing?: import("./canvasObjects").CanvasObject;
    id: string;
    type: CanvasNodeType;
    title: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  preview_edges: Array<{ source: string; target: string; directed?: boolean }>;
};

export type CanvasNodeType = "source" | "explanation" | "note" | "qa" | "folder" | "file";
export const CANVAS_NODE_LIMIT = 50000;
export const CANVAS_EDGE_LIMIT = 75000;
export type CanvasSharePermission = "view" | "edit";
export type CanvasShareSummary = {
  share_token: string;
  permission: CanvasSharePermission;
  created_at: string;
};
export type CanvasMediaKind = "link" | "image" | "pdf" | "audio" | "video" | "text" | "file";
export type CanvasMediaSlot = "left" | "right" | "bottom";

export type CanvasMedia = {
  canvasPresentation?: import("./canvasPresentation").CanvasPresentation;
  canvasObject?: import("./canvasObjects").CanvasObject;
  canvasAnnotations?: import("./canvasObjects").TextAnnotation[];
  aiInput?: boolean;
  sketch?: import("./sketch").SketchData;
  sketchPosition?: import("./sketch").SketchPosition;
  id: string;
  kind: CanvasMediaKind;
  title: string;
  url: string;
  slot: CanvasMediaSlot;
  storageMode?: "url" | "data-url";
  fileName?: string;
  mimeType?: string;
  size?: number;
  createdAt?: string;
};

export type CanvasNode = {
  identity?: import("@co-growth/contracts/graph").CanvasObjectIdentity;
  agentAuthor?: import("@co-growth/contracts/graph").CanvasAgentIdentity;
  agentRecipient?: import("@co-growth/contracts/graph").CanvasAgentIdentity | null;
  generation?: import("./canvasGeneration").CanvasGeneration | null;
  id: string;
  cardId?: string;
  collectionCardId?: string;
  canonicalUpdatedAt?: string;
  type: CanvasNodeType;
  title: string;
  subtitle?: string;
  content: string;
  comment?: string;
  media?: CanvasMedia[];
  sourceTerm?: string;
  parentNodeId?: string;
  locked?: boolean;
  collapsed?: boolean;
  maximized?: boolean;
  restoreWidth?: number;
  restoreHeight?: number;
  directoryExpanded?: boolean;
  x: number;
  y: number;
  width?: number;
  height?: number;
  createdAt?: string;
  updatedAt?: string;
};

import type { CanvasEdge } from "@co-growth/contracts/graph";
export type { CanvasEdge } from "@co-growth/contracts/graph";

export type CanvasDetail = {
  cache_revision?: string;
  canvas: { file_attachments?:boolean; objectId?:string; objectLinked?:boolean; agent_bound?: boolean; id: string; title: string; kernel_type?: "unified"; display_category?: import("./canvasCategory").CanvasDisplayCategory; canvas_type: CanvasSummary["canvas_type"]; version: number; created_at?: string; updated_at?: string };
  nodes: CanvasNode[];
  edges: CanvasEdge[];
};

export type CanvasDraft = {
  title: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
};

export type WorkspaceUpdateResponse = { ok: boolean; id: string; name: string; description: string };
export type WorkspaceTransferResponse = { ok: boolean; owner_id: string; previous_owner_role: "admin" };
