import { CANVAS_NODE_LIMIT, type CanvasMedia, type CanvasNode } from "./types";
import type { ChatImage } from "./chatImages";

export type ObjectKind = "pen" | "line" | "arrow" | "rectangle" | "ellipse" | "diamond" | "triangle" | "text" | "envelope";
export type ObjectStyle = { color: string; fill: string; strokeWidth: number; fontSize: number; bold: boolean; italic: boolean; underline: boolean; align: "left" | "center" | "right"; colorOpacity?: number; fillOpacity?: number; verticalAlign?: "top" | "middle" | "bottom"; lineStyle?: "solid" | "dashed" | "dotted"; arrowHead?: "open" | "filled" | "double" | "none" };
export type ObjectStyleKey = keyof ObjectStyle;
export type ObjectStyleSnapshot = { kind: ObjectKind; style: Required<ObjectStyle> };
export type CardEnvelopeBinding = { shape: "rectangle" | "contour"; memberIds: string[]; padding?: number };
export type CanvasObject = ObjectStyle & { version: 1; groupId?: string; rotation?: number; kind: ObjectKind; envelope?: CardEnvelopeBinding; structure?: import('./canvasStructures').StructureKind; points: [number, number][]; viewWidth: number; viewHeight: number; layer: number; annotation?: { sourceNodeId: string; annotationId: string; ai?: boolean } };
export type TextAnnotation = { field?: "title" | "body"; ai?: boolean; occurrence?: number; id: string; text: string; start: number; end: number; color: string; note: string };
export type ContextItem = { id: string; nodeId: string; title: string; text: string; images?:ChatImage[] } & ({ kind: "card" } | { kind: "text"; sourceContent: string });
export const defaultObjectStyle: Required<ObjectStyle> = { color: "#256b5b", fill: "transparent", strokeWidth: 3, fontSize: 24, bold: false, italic: false, underline: false, align: "left", colorOpacity: 1, fillOpacity: 1, verticalAlign: "top", lineStyle: "solid", arrowHead: "open" };
export const objectOf = (node?: Pick<CanvasNode, "media">) => {
  const object=node?.media?.find(item=>item.canvasObject?.version===1)?.canvasObject;
  return validDrawing(object);
};
export const validDrawing = (object?: CanvasObject) => {
  return object && ["pen","line","arrow","rectangle","ellipse","diamond","triangle","text","envelope"].includes(object.kind)
    && Array.isArray(object.points) && object.points.length>0 && object.points.length<=(object.kind === "envelope" ? 4 * CANVAS_NODE_LIMIT : 2000)
    && object.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))
    && Number.isFinite(object.viewWidth) && object.viewWidth>0 && Number.isFinite(object.viewHeight) && object.viewHeight>0 ? object : undefined;
};
export function envelopeBinding(object?: CanvasObject) {
  const binding = object?.envelope;
  return object?.kind === "envelope" && binding && (binding.shape === "rectangle" || binding.shape === "contour")
    && Array.isArray(binding.memberIds) && binding.memberIds.length > 0 && binding.memberIds.length <= CANVAS_NODE_LIMIT
    && binding.memberIds.every(id => typeof id === "string")
    ? binding : undefined;
}
export function remapEnvelopeMembers(node: CanvasNode, ids: ReadonlyMap<string, string>): CanvasNode {
  const object = objectOf(node), binding = envelopeBinding(object);
  if (!object || !binding) return node;
  const memberIds = binding.memberIds.map(id => ids.get(id)).filter((id): id is string => id !== undefined);
  return { ...node, media: objectMedia(node, { ...object, envelope: memberIds.length ? { ...binding, memberIds } : undefined }) };
}
export const annotationsOf = (node: CanvasNode): TextAnnotation[] => {
  const values=node.media?.find(item=>item.canvasAnnotations)?.canvasAnnotations;
  return Array.isArray(values) ? values.filter(value=>value && typeof value.id==="string" && typeof value.text==="string" && value.text.length>0 && typeof value.note==="string" && Number.isFinite(value.start) && Number.isFinite(value.end)) : [];
};
export const internalMedia = (item: CanvasMedia) => Boolean(item.canvasObject || item.canvasAnnotations || item.canvasPresentation);
export function objectMedia(node: CanvasNode, value: CanvasObject): CanvasMedia[] {
  return (node.media ?? []).map(item => item.canvasObject ? { ...item, canvasObject: value } : item);
}

const clampStyleNumber = (value: unknown, min: number, max: number, fallback: number) => typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
/** Defaults are read-time only, so merely opening an old canvas never rewrites it. */
export function normalizedObjectStyle(object: ObjectStyle): Required<ObjectStyle> {
  return { ...defaultObjectStyle, ...object,
    colorOpacity: clampStyleNumber(object.colorOpacity, 0, 1, 1),
    fillOpacity: clampStyleNumber(object.fillOpacity, 0, 1, 1),
    verticalAlign: ["top", "middle", "bottom"].includes(object.verticalAlign || "") ? object.verticalAlign! : "top" };
}
export function applicableObjectStyleKeys(object: Pick<CanvasObject, "kind">): ObjectStyleKey[] {
  const shared: ObjectStyleKey[] = ["color", "colorOpacity"];
  if (object.kind === "text") return [...shared, "fill", "fillOpacity", "fontSize", "bold", "italic", "underline", "align", "verticalAlign"];
  if (object.kind === "arrow") return [...shared, "strokeWidth", "lineStyle", "arrowHead"];
  return ["pen", "line", "envelope"].includes(object.kind) ? [...shared, "strokeWidth", "lineStyle"] : [...shared, "strokeWidth", "fill", "fillOpacity", "lineStyle"];
}
export function commonObjectStyleKeys(objects: readonly Pick<CanvasObject, "kind">[]): ObjectStyleKey[] {
  if (!objects.length) return [];
  return applicableObjectStyleKeys(objects[0]).filter(key => objects.every(object => applicableObjectStyleKeys(object).includes(key)));
}
export function objectStyleSnapshot(node: CanvasNode): ObjectStyleSnapshot | null {
  const object = objectOf(node);
  if (!object) return null;
  const normalized = normalizedObjectStyle(object);
  // Copy an explicit allowlist, never geometry, text, annotation bindings or group IDs.
  const style = { ...defaultObjectStyle };
  for (const key of applicableObjectStyleKeys(object)) Object.assign(style, { [key]: normalized[key] });
  return { kind: object.kind, style };
}
function validStylePatch(patch: Partial<ObjectStyle>): Partial<ObjectStyle> {
  const valid: Partial<ObjectStyle> = {};
  for (const key of ["color", "fill"] as const) {
    const value = patch[key];
    if (typeof value === "string" && (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) || key === "fill" && ["transparent", "none"].includes(value))) valid[key] = value;
  }
  for (const [key, min, max] of [["colorOpacity", 0, 1], ["fillOpacity", 0, 1], ["strokeWidth", 1, 24], ["fontSize", 10, 160]] as const) {
    if (typeof patch[key] === "number" && Number.isFinite(patch[key])) valid[key] = clampStyleNumber(patch[key], min, max, min);
  }
  for (const key of ["bold", "italic", "underline"] as const) if (typeof patch[key] === "boolean") valid[key] = patch[key];
  if (["left", "center", "right"].includes(patch.align || "")) valid.align = patch.align;
  if (["top", "middle", "bottom"].includes(patch.verticalAlign || "")) valid.verticalAlign = patch.verticalAlign;
  if (["solid", "dashed", "dotted"].includes(patch.lineStyle || "")) valid.lineStyle = patch.lineStyle;
  if (["open", "filled", "double", "none"].includes(patch.arrowHead || "")) valid.arrowHead = patch.arrowHead;
  return valid;
}
/** Apply one history-worthy operation; unrelated/locked nodes and no-ops keep their references. */
export function applyObjectStyle(nodes: CanvasNode[], ids: Iterable<string>, patch: Partial<ObjectStyle>): CanvasNode[] {
  const selected = new Set(ids), valid = validStylePatch(patch);
  let changed = false;
  const next = nodes.map(node => {
    const object = selected.has(node.id) && !node.locked && !node.generation ? objectOf(node) : undefined;
    if (!object) return node;
    const normalized = normalizedObjectStyle(object), update: Partial<ObjectStyle> = {};
    for (const key of applicableObjectStyleKeys(object)) {
      if (valid[key] !== undefined && valid[key] !== normalized[key]) Object.assign(update, { [key]: valid[key] });
    }
    if (!Object.keys(update).length) return node;
    changed = true;
    return { ...node, media: objectMedia(node, { ...object, ...update }) };
  });
  return changed ? next : nodes;
}
export function pasteObjectStyle(nodes: CanvasNode[], ids: Iterable<string>, snapshot: ObjectStyleSnapshot): CanvasNode[] {
  const keys = applicableObjectStyleKeys(snapshot), patch: Partial<ObjectStyle> = {};
  for (const key of keys) Object.assign(patch, { [key]: snapshot.style[key] });
  return applyObjectStyle(nodes, ids, patch);
}
export function annotationMedia(node: CanvasNode, annotations: TextAnnotation[]): CanvasMedia[] {
  const previous = node.media?.find(item => item.canvasAnnotations);
  return [...(node.media ?? []).filter(item => !item.canvasAnnotations), { id: previous?.id ?? crypto.randomUUID(), kind: "file", title: "文字标注", url: "", slot: "bottom", canvasAnnotations: annotations }];
}
export function createObject(kind: ObjectKind, points: [number, number][], style: ObjectStyle): CanvasNode {
  const x = Math.min(...points.map(p => p[0])), y = Math.min(...points.map(p => p[1]));
  const width = Math.max(kind === "text" ? 240 : 24, Math.max(...points.map(p => p[0])) - x);
  const height = Math.max(kind === "text" ? 100 : 24, Math.max(...points.map(p => p[1])) - y);
  const value: CanvasObject = { ...style, version: 1, kind, points: points.map(p => [p[0] - x, p[1] - y]), viewWidth: width, viewHeight: height, layer: 0 };
  return { id: crypto.randomUUID(), type: "note", title: kind === "text" ? "自由文本" : "画布图形", content: "", x, y, width, height, locked: false,
    media: [{ id: crypto.randomUUID(), kind: "file", title: "画布对象", url: "", slot: "bottom", canvasObject: value }] };
}
/** Only visible text objects participate; drawing metadata is not learning material. */
export function isCanvasContentNode(node: CanvasNode) {
  const object = objectOf(node);
  return !object || object.kind === "text";
}
export function hasCanvasContext(node: CanvasNode) {
  return isCanvasContentNode(node) && Boolean(node.content.trim() || (!objectOf(node) && node.media?.some(media => media.kind === "image")));
}
export function nodeContextItems(nodes: CanvasNode[]): ContextItem[] {
  return nodes.filter(hasCanvasContext).map(node => ({
    id: crypto.randomUUID(), nodeId: node.id, title: node.title || "未命名对象", text: node.content,
    ...(objectOf(node) ? { kind: "text" as const, sourceContent: node.content } : { kind: "card" as const })
  }));
}
export function mergeContext(current: ContextItem[], incoming: ContextItem[]) {
  // Each selection is an independent snapshot, including repeated cards/excerpts.
  const used = new Set(current.map(item => item.id));
  const next = [...current, ...incoming.map(item => {
    const id = used.has(item.id) ? crypto.randomUUID() : item.id;
    used.add(id); return id === item.id ? item : { ...item, id };
  })];
  if (next.length > 100 || next.reduce((sum, item) => sum + item.text.length, 0) > 180000 || next.some(item => item.text.length > 100000)) throw new Error("上文较长，请减少选取内容（最多 100 项、18 万字）。");
  return next;
}

/** Validate availability without replacing the user's selected snapshot. */
export function refreshContext(items: ContextItem[], nodes: readonly CanvasNode[]): ContextItem[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const refreshed = items.map(item => {
    const node = byId.get(item.nodeId);
    if (!node || !isCanvasContentNode(node)) throw new Error("上文来源已不存在，请返回调整后再试。");
    if (!item.text.trim()&&!item.images?.length) throw new Error("已选上文没有内容，请返回重新选取。");
    return item;
  });
  return mergeContext([], refreshed);
}

export function annotationRangeText(text: string, annotation: TextAnnotation): { start: number; end: number } | null {
  if (text.slice(annotation.start, annotation.end) === annotation.text) return annotation;
  let start = text.indexOf(annotation.text);
  if (annotation.occurrence) {
    for (let i=1; start>=0 && i<annotation.occurrence; i++) start=text.indexOf(annotation.text,start+annotation.text.length);
    return start < 0 ? null : {start,end:start+annotation.text.length};
  }
  return start >= 0 && text.indexOf(annotation.text, start + 1) === -1 ? { start, end: start + annotation.text.length } : null;
}

/** Match the same resolved range used by the highlighter after card edits. */
export function annotationMatchesSelection(annotation: TextAnnotation, selection: { field?: "title" | "body"; fullText: string; start: number; end: number; contentText?: string }) {
  if ((annotation.field ?? "body") !== (selection.field ?? "body") || annotation.text !== selection.fullText) return false;
  const range = selection.contentText === undefined ? annotation : annotationRangeText(selection.contentText, annotation);
  return range?.start === selection.start && range.end === selection.end;
}
