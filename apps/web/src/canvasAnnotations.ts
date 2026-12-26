import { useEffect, type RefObject } from "react";
import { annotationRangeText, type TextAnnotation } from "./canvasObjects";

// OCR has its own text coordinates and must not shift body annotation offsets.
export function canvasSelectionText(root: Node) {
  const copy=root.cloneNode(true) as ParentNode;
  copy.querySelectorAll?.("[data-canvas-selection-isolate]").forEach(node=>node.remove());
  return copy.textContent ?? "";
}
export function selectedOffsets(content: HTMLElement, range: Range) {
  const before = document.createRange(); before.selectNodeContents(content); before.setEnd(range.startContainer, range.startOffset);
  const start = canvasSelectionText(before.cloneContents()).length;
  return { start, end: start + canvasSelectionText(range.cloneContents()).length };
}

export function useCanvasAnnotations(card: RefObject<HTMLElement | null>, annotations: TextAnnotation[], content: string, locked: boolean, collapsed = false, field: "body" | "title" = "body", scope = "") {
  useEffect(()=>{
    const root=card.current?.querySelector<HTMLElement>(field === "title" ? "[data-annotation-title]" : "[data-canvas-selection-content]");
    const registry=(CSS as typeof CSS & { highlights?: Map<string, unknown> }).highlights;
    const HighlightCtor=(globalThis as typeof globalThis & {Highlight?:new (...ranges:Range[])=>unknown}).Highlight;
    if(!root||!registry||!HighlightCtor)return;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes:{node:globalThis.Node;start:number}[]=[];
    let node:globalThis.Node|null,flat="";
    while((node=walker.nextNode())){if(node.parentElement?.closest("[data-canvas-selection-isolate]"))continue;nodes.push({node,start:flat.length});flat+=node.textContent??"";}
    const names:string[]=[],rules:string[]=[];
    for(const annotation of annotations){
      if ((annotation.field ?? "body") !== field) continue;
      const span=annotationRangeText(flat,annotation);if(!span||!nodes.length)continue;
      const a=[...nodes].reverse().find(n=>n.start<=span.start),b=[...nodes].reverse().find(n=>n.start<span.end);if(!a||!b)continue;
      const range=document.createRange();range.setStart(a.node,span.start-a.start);range.setEnd(b.node,span.end-b.start);
      const name="cg-annotation-"+scope+annotation.id.replace(/[^a-zA-Z0-9-]/g,"");names.push(name);registry.set(name,new HighlightCtor(range));
      const color=/^#[0-9a-f]{6}$/i.test(annotation.color)?annotation.color:"#ffe58a";
      rules.push(`::highlight(${name}) { background-color: ${color}; color: #152019; ${annotation.note?"text-decoration: underline;":""} }`);
    }
    const style=document.createElement("style");style.textContent=rules.join("\n");document.head.append(style);
    return()=>{names.forEach(name=>registry.delete(name));style.remove();};
  },[card,annotations,content,locked,collapsed,field,scope]);
}
