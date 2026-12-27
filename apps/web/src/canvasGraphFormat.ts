import { t } from "./i18n";
import { CANVAS_EDGE_LIMIT, CANVAS_NODE_LIMIT, type CanvasDetail, type CanvasNode, type CanvasEdge } from "./types";

export const GRAPH_FILE_MAX_BYTES = 20 * 1024 * 1024;
const NS = "http://graphml.graphdrawing.org/xmlns";
const record = (value: unknown): Record<string, any> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(t("图数据结构无效"));
  return value as Record<string, any>;
};
const text = (value: unknown, fallback = "") => value == null ? fallback : typeof value === "string" ? value : typeof value === "object" ? JSON.stringify(value) : String(value);
const number = (value: unknown, fallback: number) => value == null ? fallback : Number.isFinite(Number(value)) ? Number(value) : fallback;
const identifier = (value: unknown) => { const id = text(value); if (!id || id.length > 500) throw new Error(t("图节点标识无效")); return id; };

// Validate imported and cached data at the boundary; preserve all extra application fields.
export function normalizeCanvasGraph(value: unknown): CanvasDetail {
  const raw = record(value), canvas = record(raw.canvas);
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) throw new Error(t("图数据必须包含 nodes 和 edges"));
  if (raw.nodes.length > CANVAS_NODE_LIMIT || raw.edges.length > CANVAS_EDGE_LIMIT) throw new Error(t("图数据超过节点或连线数量上限"));
  const ids = new Set<string>();
  const nodes: CanvasNode[] = raw.nodes.map((value: unknown, index: number) => {
    const node = record(value), id = identifier(node.id);
    if (ids.has(id)) throw new Error(t("图数据包含重复节点")); ids.add(id);
    return { ...node, id, type: text(node.type, "note"), title: text(node.title, t("未命名节点")), content: text(node.content), comment: text(node.comment), x: number(node.x, index % 4 * 380), y: number(node.y, Math.floor(index / 4) * 280), width: node.width == null ? undefined : Math.max(40, number(node.width, 320)), height: node.height == null ? undefined : Math.max(40, number(node.height, 220)), media: Array.isArray(node.media) ? node.media : [] } as CanvasNode;
  });
  const edgeIds = new Set<string>();
  const edges: CanvasEdge[] = raw.edges.map((value: unknown, index: number) => {
    const edge = record(value), id = identifier(edge.id ?? `edge-${index}`), source = identifier(edge.source), target = identifier(edge.target);
    if (edgeIds.has(id)) throw new Error(t("图数据包含重复连线")); edgeIds.add(id);
    if (!ids.has(source) || !ids.has(target)) throw new Error(t("图连线引用了不存在的节点"));
    if (edge.directed !== undefined && typeof edge.directed !== "boolean") throw new Error(t("图数据结构无效"));
    return { ...edge, id, source, target, label: text(edge.label) } as CanvasEdge;
  });
  // Parent references must be finite/acyclic before any renderer follows them.
  const parents = new Map(nodes.filter(node => node.parentNodeId).map(node => [node.id, String(node.parentNodeId)]));
  const done = new Set<string>();
  for (const node of nodes) {
    const path = new Set<string>(); let cursor: string | undefined = node.id;
    while (cursor && !done.has(cursor)) {
      if (!ids.has(cursor) || path.has(cursor)) throw new Error(t("图的父子关系无效或存在循环"));
      path.add(cursor); cursor = parents.get(cursor);
    }
    for (const id of path) done.add(id);
  }
  return { canvas: { ...canvas, id: identifier(canvas.id), title: text(canvas.title, t("导入的画布")), canvas_type: text(canvas.canvas_type, "knowledge_discovery"), version: number(canvas.version, 1) } as CanvasDetail["canvas"], nodes, edges };
}
export function canvasGraphJson(detail: CanvasDetail): string {
  return JSON.stringify({ format: "co-growth-graph", schema_version: 1, exported_at: new Date().toISOString(), graph: normalizeCanvasGraph(detail) }, null, 2);
}
const localName = (node: Element) => node.localName || node.nodeName.split(":").pop();
const children = (node: Element, name: string) => Array.from(node.childNodes).filter((item): item is Element => item.nodeType === 1 && localName(item as Element) === name);
export function parseCanvasGraph(input: string, parseXml = (value: string) => new DOMParser().parseFromString(value, "application/xml")): CanvasDetail {
  const source = input.replace(/^\uFEFF/, "").trim();
  if (new TextEncoder().encode(source).length > GRAPH_FILE_MAX_BYTES) throw new Error(t("图文件超过 20 MB，请拆分画布后导出"));
  if (source.startsWith("{")) {
    const envelope = record(JSON.parse(source));
    if (envelope.format !== "co-growth-graph" || envelope.schema_version !== 1) throw new Error(t("不是支持的 Co-Growth 图 JSON（需要版本 1）"));
    return normalizeCanvasGraph(envelope.graph);
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error(t("出于安全原因，不接受包含 DTD 或实体声明的 GraphML"));
  const document = parseXml(source), root = document.documentElement;
  if (!root || localName(root) !== "graphml" || root.namespaceURI !== NS || document.getElementsByTagName("parsererror").length) throw new Error(t("GraphML 文件无法解析"));
  const graphs = children(root, "graph");
  if (graphs.length !== 1) throw new Error(t("每次只能导入一张 GraphML 图"));
  const graph = graphs[0];
  if (children(graph, "hyperedge").length || children(graph, "node").some(node => children(node, "graph").length)) throw new Error(t("暂不支持超边或嵌套子图，请导出为普通节点和连线"));
  const keys = new Map(children(root, "key").map(key => [key.getAttribute("id"), { name: key.getAttribute("attr.name") || key.getAttribute("id") || "", fallback: children(key, "default")[0]?.textContent || "" }]));
  const data = (node: Element, name: string) => {
    for (const item of children(node, "data")) if (keys.get(item.getAttribute("key"))?.name === name) return item.textContent || "";
    for (const key of keys.values()) if (key.name === name) return key.fallback;
    return "";
  };
  const metadata = (node: Element, name: string) => { const value = data(node, name); return value ? record(JSON.parse(value)) : {}; };
  const originals = new Map<string, string>();
  const nodes = children(graph, "node").map((node, index) => {
    const meta = metadata(node, "co_growth_node"), xmlId = identifier(node.getAttribute("id"));
    if (originals.has(xmlId)) throw new Error(t("GraphML 包含重复节点 ID"));
    originals.set(xmlId, identifier(meta.id || xmlId));
    return {
      ...meta, id: originals.get(xmlId), title: meta.title ?? (data(node, "title") || data(node, "label") || xmlId),
      content: meta.content ?? data(node, "content"), type: meta.type || "note",
      x: meta.x ?? (data(node, "x") || index % 4 * 380), y: meta.y ?? (data(node, "y") || Math.floor(index / 4) * 280),
      width: meta.width ?? (data(node, "width") || undefined), height: meta.height ?? (data(node, "height") || undefined)
    };
  });
  const edges = children(graph, "edge").map((edge, index) => {
    const meta = metadata(edge, "co_growth_edge");
    const value = data(edge, "originalDirected") || edge.getAttribute("directed");
    return {
      ...meta, id: meta.id || edge.getAttribute("id") || `e${index}`,
      source: originals.get(edge.getAttribute("source") || ""), target: originals.get(edge.getAttribute("target") || ""),
      label: data(edge, "label"), directed: value == null ? graph.getAttribute("edgedefault") !== "undirected" : value === "true" || value === "1"
    };
  });
  return normalizeCanvasGraph({ canvas: { id: graph.getAttribute("id") || "imported", title: data(graph, "title") || t("导入的画布"), canvas_type: "knowledge_discovery", version: 1, ...metadata(graph, "co_growth_canvas") }, nodes, edges });
}
