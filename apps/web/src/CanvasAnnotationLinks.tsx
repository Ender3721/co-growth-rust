import { imageSelectionBox } from "./canvasImageText";
import { useEffect, useRef, useState } from "react";
import { useStoreApi } from "@xyflow/react";
import { annotationsOf, objectOf } from "./canvasObjects";
import type { CanvasNode } from "./types";
import { conciseOf, presentationOf } from "./canvasPresentation";

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };
type Link = { id: string; concise?: boolean; x1: number; y1: number; x2: number; y2: number };
type HighlightRegistry = { get(name: string): Iterable<Range> | undefined };

function center(box: Box): Point {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function edgeToward(box: Box, target: Point): Point {
  const from = center(box), dx = target.x - from.x, dy = target.y - from.y;
  if (!dx && !dy) return { x: box.left + box.width, y: from.y };
  const scale = Math.min(dx ? box.width / 2 / Math.abs(dx) : Infinity, dy ? box.height / 2 / Math.abs(dy) : Infinity);
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

function highlightBox(card: HTMLElement, annotationId: string, target: Point): Box | null {
  const registry = (globalThis.CSS as typeof CSS & { highlights?: HighlightRegistry } | undefined)?.highlights;
  const highlight = registry?.get("cg-annotation-" + annotationId.replace(/[^a-zA-Z0-9-]/g, ""));
  if (!highlight) return null;
  const range = Array.from(highlight)[0];
  const content = range?.startContainer.parentElement?.closest<HTMLElement>("[data-annotation-title],[data-canvas-selection-content]");
  const clip = (content ?? card).getBoundingClientRect(), cardBox = card.getBoundingClientRect();
  const visibleLeft = Math.max(clip.left, cardBox.left), visibleTop = Math.max(clip.top, cardBox.top);
  const visibleRight = Math.min(clip.right, cardBox.right), visibleBottom = Math.min(clip.bottom, cardBox.bottom);
  let closest: Box | null = null, distance = Infinity;
  for (const range of highlight) {
    if (!(range instanceof Range) || !card.contains(range.startContainer)) continue;
    for (const rect of Array.from(range.getClientRects())) {
      const left = Math.max(rect.left, visibleLeft), top = Math.max(rect.top, visibleTop);
      const width = Math.min(rect.right, visibleRight) - left, height = Math.min(rect.bottom, visibleBottom) - top;
      if (width <= 0 || height <= 0) continue;
      const box = { left, top, width, height }, point = edgeToward(box, target);
      const nextDistance = Math.hypot(point.x - target.x, point.y - target.y);
      if (nextDistance < distance) { closest = box; distance = nextDistance; }
    }
  }
  return closest;
}

function sameLinks(a: Link[], b: Link[]) {
  return a.length === b.length && a.every((line, index) => line.id === b[index].id
    && line.concise === b[index].concise
    && Math.abs(line.x1 - b[index].x1) < .25 && Math.abs(line.y1 - b[index].y1) < .25
    && Math.abs(line.x2 - b[index].x2) < .25 && Math.abs(line.y2 - b[index].y2) < .25);
}

function termBox(card: HTMLElement, term: string, field: "body" | "title" = "body"): Box | null {
  if (field === "title") {
    const input=card.querySelector<HTMLInputElement>("input.node-title-input");
    if (input?.value.includes(term)) return input.getBoundingClientRect();
  }
  const content=card.querySelector(field === "title" ? "[data-annotation-title]" : "[data-canvas-selection-content]");
  if(!content || !term || term.length>4000)return null;
  const walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT),parts:Array<{node:Node;start:number;end:number}>=[];
  let text="",node:Node|null;
  while((node=walker.nextNode())){if(node.parentElement?.closest("[data-canvas-selection-isolate]"))continue;const start=text.length;text+=node.textContent||"";parts.push({node,start,end:text.length});}
  const start=text.indexOf(term);if(start<0)return null;
  const first=parts.find(part=>part.start<=start && part.end>start),last=parts.find(part=>part.start<start+term.length && part.end>=start+term.length);
  if(!first||!last)return null;
  const range=document.createRange();range.setStart(first.node,start-first.start);range.setEnd(last.node,start+term.length-last.start);
  const clip=content.getBoundingClientRect();
  const rect=Array.from(range.getClientRects()).find(rect=>rect.bottom>clip.top && rect.top<clip.bottom);
  return rect?{left:Math.max(rect.left,clip.left),top:Math.max(rect.top,clip.top),width:Math.min(rect.right,clip.right)-Math.max(rect.left,clip.left),height:Math.min(rect.bottom,clip.bottom)-Math.max(rect.top,clip.top)}:null;
}

export function CanvasAnnotationLinks({ nodes, onRestore, restored = [] }: { nodes: CanvasNode[]; onRestore?: (id: string)=>void; restored?: string[] }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const store = useStoreApi();
  const groupRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const svg = svgRef.current, root = svg?.closest<HTMLElement>(".react-flow");
    if (!svg || !root) return;
    const byId = new Map(nodes.map(node => [node.id, node]));
    const bindings = nodes.flatMap<{node:CanvasNode;source:CanvasNode;annotationId:string;concise?:boolean}>(node => {
      const concise=!restored.includes(node.id) && conciseOf(node), parent=concise && byId.get(concise.sourceNodeId);
      if(concise && parent)return [{node,source:parent,annotationId:"",concise:true}];
      const binding = objectOf(node)?.annotation, source = binding && byId.get(binding.sourceNodeId);
      return binding && source && annotationsOf(source).some(annotation => annotation.id === binding.annotationId)
        ? [{ node, source, annotationId: binding.annotationId }] : [];
    });
    if (!bindings.length) {
      setLinks(current => current.length ? [] : current);
      return;
    }
    let frame = 0, disposed = false;
    let measuredView: Box | undefined;
    const anchors = new Map<string, Box>();
    const annotationTextBounds = new Map<string, Box>();
    const elements = new Map<string, HTMLElement>();
    const sourceIds = new Set(bindings.map(b => b.source.id));
    const elementFor = (id:string) => {
      const cached=elements.get(id);
      if(cached?.isConnected)return cached;
      const element=root.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if(element)elements.set(id,element);
      return element;
    };
    const invalidate = (id?:string) => {
      if(!id){anchors.clear();annotationTextBounds.clear();return;}
      annotationTextBounds.delete(id);
      for(const binding of bindings)if(binding.source.id===id)anchors.delete(binding.node.id);
    };
    const logicalBox = (id:string):Box|null => {
      const node=store.getState().nodeLookup.get(id);
      if(!node)return null;
      return {left:node.internals.positionAbsolute.x,top:node.internals.positionAbsolute.y,width:node.measured.width||node.width||0,height:node.measured.height||node.height||0};
    };
    const measure = () => {
      frame=0;if(disposed)return;
      const state=store.getState(), [x,y,zoom]=state.transform;
      const view={left:(-x-80)/zoom,top:(-y-80)/zoom,width:(state.width+160)/zoom,height:(state.height+160)/zoom};
      measuredView = view;
      const intersects=(box:Box)=>box.left<view.left+view.width&&box.left+box.width>view.left&&box.top<view.top+view.height&&box.top+box.height>view.top;
      const next:Link[]=[];
      let rootBox:DOMRect|undefined;
      for(const binding of bindings){
        const source=logicalBox(binding.source.id),targetNode=logicalBox(binding.node.id);
        let target=targetNode;
        if(!source?.width||!target?.width)continue;
        const bounds={left:Math.min(source.left,target.left),top:Math.min(source.top,target.top),width:Math.max(source.left+source.width,target.left+target.width)-Math.min(source.left,target.left),height:Math.max(source.top+source.height,target.top+target.height)-Math.min(source.top,target.top)};
        if(!intersects(bounds))continue;
        // Point at the visible annotation text, not the empty remainder of its resize box.
        if(!binding.concise){
          let text=annotationTextBounds.get(binding.node.id);
          if(!text&&intersects(target)){
            const element=elementFor(binding.node.id),content=element?.querySelector<HTMLElement>('.free-text-inline-mirror,.free-text-content > span');
            if(element&&content){
              const outer=element.getBoundingClientRect(),rect=content.getBoundingClientRect(),clip=content.closest('.free-text')!.getBoundingClientRect();
              const left=Math.max(rect.left,clip.left),top=Math.max(rect.top,clip.top),width=Math.min(rect.right,clip.right)-left,height=Math.min(rect.bottom,clip.bottom)-top;
              if(width>0&&height>0){text={left:(left-outer.left)/zoom,top:(top-outer.top)/zoom,width:width/zoom,height:height/zoom};annotationTextBounds.set(binding.node.id,text);}
            }
          }
          if(text)target={left:target.left+text.left,top:target.top+text.top,width:text.width,height:text.height};
        }
        let local=anchors.get(binding.node.id);
        // Cache text offsets in canvas coordinates. Panning/zooming never changes
        // those offsets, and offscreen endpoints need no DOM or Range measurement.
        if(!local&&intersects(source)){
          const sourceElement=elementFor(binding.source.id);
          const card=sourceElement?.querySelector<HTMLElement>("[data-canvas-selection-card]") ?? sourceElement;
          if(card&&!sourceElement?.querySelector('[data-canvas-viewport-placeholder]')){
            const cardBox=sourceElement!.getBoundingClientRect();
            if(cardBox.width&&cardBox.height){
              rootBox??=root.getBoundingClientRect();
              const targetPoint={x:rootBox.left+x+(target.left+target.width/2)*zoom,y:rootBox.top+y+(target.top+target.height/2)*zoom};
              const from=binding.concise?(presentationOf(binding.node)?.imageSource?imageSelectionBox(card,presentationOf(binding.node)?.imageSource):termBox(card,binding.node.sourceTerm||binding.node.title,presentationOf(binding.node)?.sourceField)):highlightBox(card,binding.annotationId,targetPoint);
              if(from){local={left:(from.left-cardBox.left)/zoom,top:(from.top-cardBox.top)/zoom,width:from.width/zoom,height:from.height/zoom};anchors.set(binding.node.id,local);}
            }
          }
        }
        const from=local?{...local,left:source.left+local.left,top:source.top+local.top}:source;
        const start=edgeToward(from,center(target)),end=edgeToward(target,start);
        next.push({id:binding.node.id,concise:binding.concise,x1:start.x,y1:start.y,x2:end.x,y2:end.y});
      }
      setLinks(current=>sameLinks(current,next)?current:next);
    };
    const schedule=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(measure);};
    const transform=()=>{const [x,y,z]=store.getState().transform;groupRef.current?.setAttribute('transform',`translate(${x} ${y}) scale(${z})`);};
    const unsubscribe=store.subscribe((state,previous)=>{
      if (state.transform !== previous.transform) {
        transform();
        const [x, y, zoom] = state.transform, view = measuredView;
        if (!view || -x / zoom < view.left || -y / zoom < view.top ||
            (state.width-x) / zoom > view.left+view.width || (state.height-y) / zoom > view.top+view.height) schedule();
      }
      if(state.nodes!==previous.nodes||state.width!==previous.width||state.height!==previous.height)schedule();
    });
    const resize=new ResizeObserver(entries=>{
      for(const entry of entries){const id=(entry.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id;if(id)invalidate(id);}
      schedule();
    });
    resize.observe(root);
    const observed=new WeakSet<Element>();
    const observedIds=new Set([...sourceIds,...bindings.filter(binding=>!binding.concise).map(binding=>binding.node.id)]);
    const observeSources=()=>{for(const id of observedIds){const element=elementFor(id);if(element&&!observed.has(element)){observed.add(element);resize.observe(element);}}};
    observeSources();
    const nodeLayer=root.querySelector('.react-flow__nodes');
    const mutation=new MutationObserver(records=>{
      const changed = new Set<string>();
      for (const record of records) {
        const element = record.target instanceof Element ? record.target : record.target.parentElement;
        const id = element?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
        if (id && observedIds.has(id)) changed.add(id);
        if (element === nodeLayer) for (const child of [...record.addedNodes, ...record.removedNodes]) {
          if (child instanceof HTMLElement && child.dataset.id && observedIds.has(child.dataset.id)) changed.add(child.dataset.id);
        }
      }
      if (changed.size) { changed.forEach(invalidate); observeSources(); schedule(); }
    });
    if(nodeLayer)mutation.observe(nodeLayer,{childList:true,subtree:true,characterData:true});
    const scroll=(event:Event)=>{const id=(event.target instanceof Element?event.target:null)?.closest<HTMLElement>('.react-flow__node')?.dataset.id;if(id&&observedIds.has(id)){invalidate(id);schedule();}};
    const fonts=()=>{invalidate();schedule();};
    root.addEventListener('scroll',scroll,{passive:true,capture:true});document.fonts?.addEventListener('loadingdone',fonts);
    transform();schedule();
    return()=>{disposed=true;cancelAnimationFrame(frame);unsubscribe();resize.disconnect();mutation.disconnect();root.removeEventListener('scroll',scroll,true);document.fonts?.removeEventListener('loadingdone',fonts);};
  }, [nodes, restored, store]);

  return <svg ref={svgRef} className="canvas-annotation-links" focusable="false"
    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 6, overflow: "hidden" }}>
    <defs><marker id="canvas-concise-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--canvas-annotation-line, #899a88)"/></marker></defs>
    {/* Short links remain clickable when a longer descendant link overlaps them. */}
    <g ref={groupRef}>{[...links].sort((a,b)=>Math.hypot(b.x2-b.x1,b.y2-b.y1)-Math.hypot(a.x2-a.x1,a.y2-a.y1)).map(link => <g key={link.id}>
      <line data-annotation-object={link.id} x1={link.x1} y1={link.y1} x2={link.x2} y2={link.y2}
        markerEnd="url(#canvas-concise-arrow)" stroke="var(--canvas-annotation-line, #899a88)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinecap="round" opacity={.55} />
      {link.concise && <line className="nodrag nopan" data-concise-link={link.id} role="button" aria-label="恢复原卡" tabIndex={0}
        x1={link.x1} y1={link.y1} x2={link.x2} y2={link.y2} stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke" style={{pointerEvents:"stroke",cursor:"pointer"}}
        onClick={event=>{event.stopPropagation();onRestore?.(link.id);}} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onRestore?.(link.id);}}}><title>恢复原卡</title></line>}
    </g>)}</g>
  </svg>;
}
