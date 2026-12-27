import { useId, useLayoutEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Position, useInternalNode, type EdgeProps, type InternalNode } from "@xyflow/react";
import { CANVAS_RELATION_LABEL_LIMIT } from "@co-growth/contracts/graph";
import { RelationLabel, type RelationLabelActions } from "./RelationControls";
import { canvasEdgePorts, canvasTextEdgePorts } from "./canvasEdgePorts";
import { t } from "./i18n";
import { WireLayer } from "./features/canvas-workspace";

function cardBounds(node: InternalNode | undefined) {
  if (!node || node.type !== "canvasNode") return null;
  const width = typeof node.style?.width === "number" ? node.style.width : node.measured?.width;
  const height = typeof node.style?.height === "number" ? node.style.height : node.measured?.height;
  if (!width || !height) return null;
  const { x, y } = node.internals.positionAbsolute;
  return { x, y, width, height };
}

const positions = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };

// Use live card bounds while retaining the highlighted source line in text links.
export function CompactCanvasEdge(props: EdgeProps) {
  const relation=props.data?.relation as RelationLabelActions|undefined;
  const gradientId = useId();
  const source = cardBounds(useInternalNode(props.source));
  const target = cardBounds(useInternalNode(props.target));
  const ports = source && target ? props.type === "textCanvas"
    ? canvasTextEdgePorts(source, target, props.sourceY) : canvasEdgePorts(source, target) : null;
  const endpoints = {
    sourceX: ports?.source.x ?? props.sourceX, sourceY: ports?.source.y ?? props.sourceY,
    targetX: ports?.target.x ?? props.targetX, targetY: ports?.target.y ?? props.targetY,
    sourcePosition: ports ? positions[ports.source.side] : props.sourcePosition,
    targetPosition: ports ? positions[ports.target.side] : props.targetPosition
  };
  let [path, labelX, labelY] = getBezierPath(endpoints);
  const group=props.data?.lane as {index:number;count:number}|undefined;
  const lane=group?.index??0;
  if(source&&props.source===props.target){
    const x=source.x+source.width/2,sign=lane%2?1:-1,y=source.y+(sign===1?source.height:0);
    const h=sign*(85+55*Math.floor(lane/2)),r=Math.min(44,source.width*.24);
    path="M"+(x-r)+" "+y+" C"+(x-2*r)+" "+(y+h)+" "+(x+2*r)+" "+(y+h)+" "+(x+r)+" "+y;
    labelX=x;labelY=y+h*.75;
  }else if(group&&source&&target&&ports){
    // Use the same screen axis in either direction. Fan out the arrowheads as
    // well as the midpoints, leaving text anchors attached to their source line.
    const horizontal=ports.source.side==="left"||ports.source.side==="right";
    const rank=group.index-(group.count-1)/2;
    const spread=(side:string,box:NonNullable<typeof source>)=>{
      const verticalSide=side==="left"||side==="right";
      const extent=verticalSide?box.height:box.width;
      const amount=rank*Math.min(18,Math.max(0,extent-30)/group.count);
      return verticalSide?[0,amount]:[amount,0];
    };
    const [dx,dy]=props.type==="textCanvas"?[0,0]:spread(ports.source.side,source);
    const [du,dv]=spread(ports.target.side,target);
    const x=endpoints.sourceX+dx,y=endpoints.sourceY+dy,u=endpoints.targetX+du,v=endpoints.targetY+dv;
    labelX=(endpoints.sourceX+endpoints.targetX)/2+(horizontal?0:rank*125);
    labelY=(endpoints.sourceY+endpoints.targetY)/2+(horizontal?rank*42:0);
    const a=2*labelX-(x+u)/2,b=2*labelY-(y+v)/2;
    path="M"+x+" "+y+" Q"+a+" "+b+" "+u+" "+v;
  }
  const sourceSelected = props.data?.sourceSelected === true;
  const targetSelected = props.data?.targetSelected === true;
  const highlighted = sourceSelected || targetSelected;
  const gradientStroke = `url(#${gradientId})`;
  const action = props.data?.conciseAction as { disabled: boolean; busy?: boolean; onClick: () => void } | undefined;
  return <>
    {highlighted && <>
      <defs><linearGradient id={gradientId} gradientUnits="userSpaceOnUse"
        x1={endpoints.sourceX} y1={endpoints.sourceY} x2={endpoints.targetX} y2={endpoints.targetY}>
        <stop offset="0%" stopColor={sourceSelected ? "var(--blue)" : "var(--canvas-edge-far-blue)"}/>
        <stop offset="50%" stopColor="var(--blue)" stopOpacity={0.75}/>
        <stop offset="100%" stopColor={targetSelected ? "var(--blue)" : "var(--canvas-edge-far-blue)"}/>
      </linearGradient></defs>
      <g className="canvas-edge-glow" aria-hidden="true" pointerEvents="none" fill="none" stroke={gradientStroke} strokeLinecap="round">
        <path d={path} vectorEffect="non-scaling-stroke" strokeWidth={13} strokeOpacity={0.04}/>
        <path d={path} vectorEffect="non-scaling-stroke" strokeWidth={9} strokeOpacity={0.08}/>
        <path d={path} vectorEffect="non-scaling-stroke" strokeWidth={6} strokeOpacity={0.13}/>
        <path d={path} vectorEffect="non-scaling-stroke" strokeWidth={3.5} strokeOpacity={0.2}/>
      </g>
    </>}
    <BaseEdge id={props.id} path={path} style={highlighted ? { ...props.style, stroke: gradientStroke } : props.style}
      vectorEffect="non-scaling-stroke" markerStart={props.markerStart} markerEnd={props.markerEnd} interactionWidth={props.interactionWidth}/>
    {props.data?.cuttable === true && <path className="nodrag nopan" d={path} fill="none" stroke="transparent" strokeWidth={14}
    vectorEffect="non-scaling-stroke" pointerEvents="stroke" data-cut-edge={props.id}>
      <title>{t("单击剪断此连线，按住拖动可连续剪线")}</title>
    </path>}
    {relation?.inspect&&<path className="nodrag nopan" d={path} fill="none" stroke="transparent"
      vectorEffect="non-scaling-stroke" strokeWidth={18} pointerEvents="stroke" data-inspect-edge={props.id}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();relation.start(props.id);}}
      onDoubleClick={e=>e.stopPropagation()}/>}
    <WireLayer id={props.id} path={path} source={props.source} target={props.target}/>
    <RelationLabel id={props.id} x={labelX} y={labelY} label={String(props.label ?? "")} labelStyle={props.labelStyle}
      limit={CANVAS_RELATION_LABEL_LIMIT} actions={relation}
      maxWidth={group?(ports?.source.side==="top"||ports?.source.side==="bottom"?110:Math.min(165,Math.max(38,Math.abs(endpoints.targetX-endpoints.sourceX)-12))):undefined}/>
    {action && <EdgeLabelRenderer><button type="button" className="canvas-edge-concise-button nodrag nopan"
    aria-busy={!!action.busy} data-concise-target={props.target} disabled={action.disabled} title="将这张子卡切换为简洁标注"
    style={{transform:`translate(-50%, -100%) translate(${labelX}px, ${labelY-18}px)`}}
    onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();action.onClick();}}>简洁标注{action.busy && <LoaderCircle className="spin" size={13} aria-label="正在生成摘要"/>}</button></EdgeLabelRenderer>}</>;
}


type CutPoint = { clientX: number; clientY: number };

function crossedEdges(surface: HTMLElement, from: CutPoint, to: CutPoint, ids: Set<string>) {
  const dx = to.clientX - from.clientX, dy = to.clientY - from.clientY;
  // The editable stroke is 14 screen pixels wide. Sample between events as well as at the pointer.
  const steps = Math.ceil(Math.hypot(dx, dy) / 6);
  for (let i = 1; i <= steps; i++) {
    const x = from.clientX + dx * i / steps, y = from.clientY + dy * i / steps;
    for (const hit of document.elementsFromPoint(x, y)) {
      if (!hit.closest(".react-flow__edge") || hit.closest(".react-flow") !== surface) break;
      const id = hit.getAttribute("data-cut-edge");
      if (id) ids.add(id);
    }
  }
}

/** Preview the whole gesture on the surface. Releasing it creates a single undoable edit. */
export function CanvasEdgeCutTrail({ onPreview, onCut }: {
  onPreview: (ids: ReadonlySet<string> | null) => void;
  onCut: (ids: ReadonlySet<string>) => void;
}) {
  const trail = useRef<SVGPolylineElement>(null);
  useLayoutEffect(() => {
    const line = trail.current, overlay = line?.ownerSVGElement;
    const surface = overlay?.closest<HTMLDivElement>(".react-flow");
    if (!line || !overlay || !surface) return;
    let cancel: (() => void) | undefined;
    const start = (down: PointerEvent) => {
      if (down.button !== 0 || down.pointerType !== "mouse" || !(down.target instanceof SVGPathElement)) return;
      const source = down.target, first = source.getAttribute("data-cut-edge");
      if (!first || source.closest(".react-flow") !== surface) return;
      cancel?.();
      const listeners = new AbortController();
      const options = { capture: true, passive: true, signal: listeners.signal };
      const bounds = overlay.getBoundingClientRect();
      const point = (p: CutPoint) => `${p.clientX - bounds.left},${p.clientY - bounds.top}`;
      const points = [point(down)], ids = new Set([first]);
      let previous: CutPoint = down, cutting = false, shown = 0;
      line.setAttribute("points", points[0]);
      overlay.setAttribute("data-active", "");
      source.setPointerCapture(down.pointerId);

      const clear = () => {
        listeners.abort();
        for (const owner of [source, overlay]) {
          if (owner.hasPointerCapture(down.pointerId)) owner.releasePointerCapture(down.pointerId);
        }
        overlay.removeAttribute("data-active");
        if (shown) onPreview(null);
        cancel = undefined;
      };
      cancel = clear;
      const advance = (p: CutPoint) => {
        if (p.clientX === previous.clientX && p.clientY === previous.clientY) return;
        crossedEdges(surface, previous, p, ids);
        previous = p;
        points.push(point(p));
        if (points.length > 20) points.shift();
        if (!cutting && Math.hypot(p.clientX - down.clientX, p.clientY - down.clientY) >= 12) {
          cutting = true;
        }
      };
      window.addEventListener("pointermove", e => {
        if (e.pointerId !== down.pointerId) return;
        if (!(e.buttons & 1)) { clear(); return; }
        for (const sample of e.getCoalescedEvents?.() ?? []) advance(sample);
        advance(e);
        line.setAttribute("points", points.join(" "));
        if (cutting && ids.size > shown) {
          if (!shown) overlay.setPointerCapture(down.pointerId);
          shown = ids.size;
          onPreview(new Set(ids));
        }
      }, options);
      window.addEventListener("pointerup", e => {
        if (e.pointerId !== down.pointerId || e.button !== 0) return;
        advance(e);
        if (cutting) {
          onCut(ids);
        } else {
          const modified = [down, e].some(p => p.altKey || p.ctrlKey || p.metaKey || p.shiftKey);
          // Pointer capture keeps e.target on the starting path even if the release missed it.
          if (!modified && e.buttons === 0 && document.elementFromPoint(e.clientX, e.clientY) === source) {
            onCut(new Set([first]));
          }
        }
        clear();
      }, options);
      window.addEventListener("pointercancel", e => { if (e.pointerId === down.pointerId) clear(); }, options);
      window.addEventListener("blur", clear, { signal: listeners.signal });
      window.addEventListener("keydown", e => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); clear(); }
      }, { capture: true, signal: listeners.signal });
    };
    surface.addEventListener("pointerdown", start, true);
    return () => { cancel?.(); surface.removeEventListener("pointerdown", start, true); };
  }, [onPreview, onCut]);
  return <svg className="canvas-edge-cut-trail nodrag nopan" aria-hidden="true"><polyline ref={trail}/></svg>;
}

export const canvasEdgeTypes = { compactCanvas: CompactCanvasEdge, adaptiveCanvas: CompactCanvasEdge, textCanvas: CompactCanvasEdge };
