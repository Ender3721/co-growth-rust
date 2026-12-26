import { createAnnotationObject } from "./canvasAnnotationObjects";
import { annotationMedia, annotationMatchesSelection, annotationsOf, objectOf, type TextAnnotation } from "./canvasObjects";
import { CANVAS_NODE_LIMIT, type CanvasNode } from "./types";

export type GuideAnnotationPlan = { intent:"explicit"|"suggested"; node_ids:string[]; task:string; confirmation:boolean };
export type GuideAnnotationFile = {
  id:string; title:string; source_hash:string; reason?:string;
  marks:{field:"title"|"body"; text:string; start:number; end:number; occurrence:number; note:string}[];
};

export async function verifyAnnotationSources(nodes: CanvasNode[], files: GuideAnnotationFile[]) {
  await Promise.all(files.map(async file => {
    const node = nodes.find(item => item.id === file.id);
    if (!node) throw new Error("标注目标已移除，请重新提问。");
    const bytes = new TextEncoder().encode(JSON.stringify([node.title || "", node.content || ""]));
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2,"0")).join("");
    if (hash !== file.source_hash) throw new Error("卡片内容已变化，请重新生成标注。");
  }));
}

export function addGuideAnnotations(nodes: CanvasNode[], files: GuideAnnotationFile[]) {
  const next = [...nodes], skipped: string[] = [];
  let added = 0, updated = 0, existing = 0;
  for (const file of files) {
    const index = next.findIndex(n => n.id === file.id);
    if (index < 0) throw new Error("标注目标已移除，请重试。");
    if (!file.marks.length) skipped.push((file.title || "无标题卡片") + "（" + (file.reason || "未定位到有依据的选段") + "）");
    for (const mark of file.marks) {
      const source = next[index], content = mark.field === "title" ? source.title : source.content;
      if (content.slice(mark.start, mark.end) !== mark.text || !mark.text.trim()) throw new Error("选段已变化，请重试。");
      const annotations = annotationsOf(source);
      const highlighted = annotations.find(a => annotationMatchesSelection(a, { ...mark, fullText:mark.text, contentText:content }));
      if (highlighted?.note.trim()) {
        if (!highlighted.ai || highlighted.note === mark.note) { existing++; continue; }
        const boundIndex = next.findIndex(n => {
          const binding = objectOf(n)?.annotation;
          return binding?.sourceNodeId === source.id && binding.annotationId === highlighted.id;
        });
        if (boundIndex >= 0) {
          next[index] = { ...source, media:annotationMedia(source, annotations.map(a => a.id === highlighted.id ? { ...a, ...mark } : a)) };
          next[boundIndex] = { ...next[boundIndex], content:mark.note };
          updated++;
          continue;
        }
      }
      if (next.length >= CANVAS_NODE_LIMIT) throw new Error("标注将超过画布节点上限，请减少目标。");
      const annotation: TextAnnotation = { ...mark, id:highlighted?.id ?? crypto.randomUUID(), color:highlighted?.color ?? "#ffe58a", ai:true };
      next[index] = { ...source, media:annotationMedia(source,[...annotations.filter(item=>item.id!==annotation.id),annotation]) };
      next.push(createAnnotationObject(source, annotation, next, mark.field === "title" ? 24 : undefined));
      added++;
    }
  }
  const sources = new Set(files.filter(file => file.marks.length).map(file => file.id));
  const bodySources = new Set(files.filter(file => file.marks.some(mark => mark.field === "body")).map(file => file.id));
  const byId = new Map(next.map(node => [node.id, node])), ancestors = new Set<string>();
  for (const id of sources) {
    const seen = new Set<string>(); let parent = byId.get(id)?.parentNodeId;
    while (parent && !seen.has(parent)) {
      seen.add(parent); ancestors.add(parent); parent = byId.get(parent)?.parentNodeId;
    }
  }
  let revealed = false;
  const visible = next.map(node => {
    const openDirectory = ancestors.has(node.id) && node.type === "folder" && node.directoryExpanded !== true;
    const openBody = bodySources.has(node.id) && node.collapsed;
    if (!openDirectory && !openBody) return node;
    revealed = true;
    return { ...node, ...(openDirectory ? { directoryExpanded:true } : {}), ...(openBody ? { collapsed:false } : {}) };
  });
  const focusIds = visible.filter(node => sources.has(node.id) || sources.has(objectOf(node)?.annotation?.sourceNodeId ?? "")).map(node => node.id);
  return { nodes:visible, added, updated, existing, skipped, revealed, focusIds };
}
