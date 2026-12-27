import { CANVAS_EDGE_LIMIT, CANVAS_NODE_LIMIT, type CanvasEdge, type CanvasNode } from "./types";
import { conciseOf } from "./canvasPresentation";
import { objectOf, remapEnvelopeMembers } from "./canvasObjects";
import { validateCanvasFileDraft } from "./canvasFiles";

export type CanvasClipboard = { format: "co-growth-cards"; version: 1; nodes: CanvasNode[]; edges: CanvasEdge[] };
const attribute = "data-co-growth-cards";

/** A data-only envelope, carried alongside the PNG; it is never evaluated as code. */
export function canvasClipboardHtml(value: CanvasClipboard, image?: string) {
  const encoded = encodeURIComponent(JSON.stringify(value));
  const text = canvasClipboardText(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div ${attribute}="${encoded}">${image ? `<img src="${image}" alt="Co-Growth cards">` : `<pre>${text}</pre>`}</div>`;
}

export function canvasClipboardText(value: CanvasClipboard) {
  return value.nodes.map(node => conciseOf(node)?.summary ?? [node.title, node.content].filter(Boolean).join("\n\n")).join("\n\n");
}

export function readCanvasClipboard(html: string): CanvasClipboard | null {
  if (!html.includes(attribute)) return null;
  const invalid = () => new Error("剪贴板中的卡片数据不完整，请重新复制。");
  if (html.length > 240 * 1024 * 1024) throw invalid();
  const encoded = new DOMParser().parseFromString(html, "text/html").querySelector(`[${attribute}]`)?.getAttribute(attribute);
  if (!encoded) return null;
  let value: CanvasClipboard;
  try { value = JSON.parse(decodeURIComponent(encoded)); } catch { throw invalid(); }
  if (!value || value.format !== "co-growth-cards" || value.version !== 1 || !Array.isArray(value.nodes) || !value.nodes.length
    || value.nodes.length > CANVAS_NODE_LIMIT || !Array.isArray(value.edges) || value.edges.length > CANVAS_EDGE_LIMIT) throw invalid();
  const ids = new Set<string>();
  for (const node of value.nodes) {
    if (!node || typeof node.id !== "string" || !node.id || ids.has(node.id)
      || !["source", "explanation", "note", "qa", "folder", "file"].includes(node.type)
      || typeof node.title !== "string" || typeof node.content !== "string"
      || !Number.isFinite(node.x) || !Number.isFinite(node.y)
      || [node.width, node.height].some(size => size != null && (!Number.isFinite(size) || size <= 0 || size > 50000))
      || [node.subtitle, node.comment, node.sourceTerm, node.parentNodeId].some(text => text != null && typeof text !== "string")
      || node.media != null && (!Array.isArray(node.media) || node.media.some(media => !media || typeof media.id !== "string"
        || typeof media.title !== "string" || typeof media.url !== "string"
        || !["link", "image", "pdf", "audio", "video", "text", "file"].includes(media.kind)))) throw invalid();
    ids.add(node.id);
    for (const media of node.media || []) {
      if (media.canvasObject && !objectOf({ media: [media] })) throw invalid();
      if (media.canvasAnnotations && (!Array.isArray(media.canvasAnnotations) || media.canvasAnnotations.some(note => !note
        || typeof note.id !== "string" || typeof note.text !== "string" || typeof note.note !== "string"
        || typeof note.color !== "string" || !Number.isFinite(note.start) || !Number.isFinite(note.end)))) throw invalid();
      if (media.sketch && (media.sketch.version !== 1 || !Number.isFinite(media.sketch.width) || !Number.isFinite(media.sketch.height)
        || !Array.isArray(media.sketch.strokes) || media.sketch.strokes.some(stroke => !stroke || typeof stroke.color !== "string"
          || !Number.isFinite(stroke.width) || !Array.isArray(stroke.points) || stroke.points.some(point => !Array.isArray(point)
            || point.length !== 2 || !point.every(Number.isFinite))))) throw invalid();
    }
  }
  const parents = new Map(value.nodes.map(node => [node.id, node.parentNodeId]));
  const checked = new Set<string>();
  for (const node of value.nodes) {
    const visiting = new Set<string>(); let id: string | undefined = node.id;
    while (id && ids.has(id) && !checked.has(id)) {
      if (visiting.has(id)) throw invalid();
      visiting.add(id); id = parents.get(id);
    }
    for (const id of visiting) checked.add(id);
  }
  if (value.edges.some(edge => !edge || !ids.has(edge.source) || !ids.has(edge.target)
    || edge.label != null && typeof edge.label !== "string" || edge.description !== undefined && typeof edge.description !== "string"
    || edge.directed !== undefined && typeof edge.directed !== "boolean")) throw invalid();
  validateCanvasFileDraft(value);
  return value;
}

export function selectCanvasClipboard(nodes: CanvasNode[], edges: CanvasEdge[], selected: string[], folded?: ReadonlyMap<string, { nodeIds: ReadonlySet<string> }>): CanvasClipboard {
  const ids = new Set(selected);
  for (const id of selected) for (const member of folded?.get(id)?.nodeIds ?? []) ids.add(member);
  // Notes attached to a copied highlight travel with their source card.
  for (const node of nodes) {
    const binding = objectOf(node)?.annotation;
    if (binding && ids.has(binding.sourceNodeId)) ids.add(node.id);
  }
  return structuredClone({ format: "co-growth-cards", version: 1,
    nodes: nodes.filter(node => ids.has(node.id)), edges: edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)) });
}

/** Independent instances: no canonical-card link or runnable generation request. */
export function duplicateCanvasClipboard(value: CanvasClipboard, offset: { x: number; y: number }) {
  const ids = new Map(value.nodes.map(node => [node.id, crypto.randomUUID()]));
  const now = new Date().toISOString();
  const groups = new Map<string,string>();
  const nodes = structuredClone(value.nodes).map(node => {
    const { cardId, collectionCardId, canonicalUpdatedAt, generation, ...copy } = node;
    copy.id = ids.get(node.id)!;
    copy.parentNodeId = ids.get(node.parentNodeId || "");
    if (copy.sourceTerm?.startsWith("capture:")) copy.sourceTerm = undefined;
    if (copy.subtitle === "个人卡片 · 自动同步") copy.subtitle = undefined;
    copy.x += offset.x; copy.y += offset.y;
    copy.createdAt = now; copy.updatedAt = now;
    for (const media of copy.media || []) {
      if(media.canvasObject?.groupId){const old=media.canvasObject.groupId;if(!groups.has(old))groups.set(old,crypto.randomUUID());media.canvasObject.groupId=groups.get(old);}
      if(media.canvasPresentation){
        media.canvasPresentation.folded=false;
        const concise=media.canvasPresentation.concise;
        if(concise){concise.x+=offset.x;concise.y+=offset.y;if(ids.has(concise.sourceNodeId))concise.sourceNodeId=ids.get(concise.sourceNodeId)!;else concise.active=false;}
      }
      const binding = media.canvasObject?.annotation;
      if (binding) media.canvasObject!.annotation = ids.has(binding.sourceNodeId)
        ? { ...binding, sourceNodeId: ids.get(binding.sourceNodeId)! } : undefined;
    }
    return remapEnvelopeMembers(copy, ids);
  });
  const edges = value.edges.map(edge => ({ id: crypto.randomUUID(), source: ids.get(edge.source)!, target: ids.get(edge.target)!, label: edge.label, description: edge.description, directed: edge.directed }));
  return { nodes, edges };
}
