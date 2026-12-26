import { useStore } from "@xyflow/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MessageSquareText, MessageCircleQuestion } from "lucide-react";
import { t } from "./i18n";
import "./canvasLayers.css";

/** Transient actions for the selected cards, separate from layout controls. */
export function CanvasSelectionOrb({ ids, onReconstruct, onQuestion }: {
  ids: string[]; onReconstruct: () => void; onQuestion?: () => void;
}) {
  const nodes = useStore(state => state.nodes);
  const [x,y,zoom] = useStore(state => state.transform);
  const width = useStore(state => state.width), height = useStore(state => state.height);
  const selected = nodes.filter(node => ids.includes(node.id) && !node.hidden);
  const signature = `${x}:${y}:${zoom}`;
  const [settled,setSettled] = useState(signature);
  // Covers wheel/touch zoom, native pan, custom middle/keyboard pan and fit-view.
  // A changed transform hides the controls in the same render, before the timer.
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(signature),180);
    return () => window.clearTimeout(timer);
  },[signature]);
  const ref = useRef<HTMLDivElement>(null);
  const [revision,setRevision] = useState(0);
  const moving = settled !== signature || selected.some(node => node.dragging);
  const visible = selected.length > 1 && !moving && width >= 80 && height >= 86;
  useEffect(() => {
    const root = ref.current?.closest('.react-flow')?.parentElement;
    if (!root) return;
    const observer = new ResizeObserver(() => setRevision(value => value+1));
    root.querySelectorAll('.canvas-editor-toolbar,.canvas-right-dock,.canvas-left-dock,.canvas-layer-toolbar').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  },[visible,ids.join('\n')]);
  useLayoutEffect(() => {
    const element = ref.current, surface = element?.closest('.react-flow');
    if (!visible || !element || !surface) return;
    const bounds = surface.getBoundingClientRect(), box = element.getBoundingClientRect();
    const selectedRects = selected.map(node => ({left: node.position.x*zoom+x, top:node.position.y*zoom+y,
      right:(node.position.x+(node.measured?.width ?? node.width ?? 0))*zoom+x,
      bottom:(node.position.y+(node.measured?.height ?? node.height ?? 0))*zoom+y}));
    const left = Math.min(...selectedRects.map(r=>r.left)), right = Math.max(...selectedRects.map(r=>r.right));
    const top = Math.min(...selectedRects.map(r=>r.top)), bottom = Math.max(...selectedRects.map(r=>r.bottom));
    if (right<0 || left>width || bottom<0 || top>height) { element.style.visibility='hidden';return; }
    const hard = Array.from((surface.parentElement ?? surface).querySelectorAll('.canvas-editor-toolbar,.canvas-top-notices,.canvas-left-dock,.canvas-right-dock > *,.react-flow__controls,.canvas-layer-toolbar'))
      .map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height)
      .map(r=>({left:r.left-bounds.left,right:r.right-bounds.left,top:r.top-bounds.top,bottom:r.bottom-bounds.top}));
    // Use stored geometry rather than measuring every DOM card while panning.
    const cards = nodes.filter(node=>!node.hidden).map(node=>({left:node.position.x*zoom+x,top:node.position.y*zoom+y,
      right:(node.position.x+(node.measured?.width ?? node.width ?? 0))*zoom+x,
      bottom:(node.position.y+(node.measured?.height ?? node.height ?? 0))*zoom+y}))
      .filter(r=>r.right>0&&r.left<width&&r.bottom>0&&r.top<height);
    const clamp = (left:number,top:number) => ({left:Math.max(8,Math.min(left,width-box.width-8)),top:Math.max(8,Math.min(top,height-box.height-8))});
    const origin = clamp((Math.max(left,0)+Math.min(right,width)-box.width)/2,(Math.max(top,0)+Math.min(bottom,height)-box.height)/2);
    const nearby = [...cards].sort((a,b)=>Math.hypot(a.left-origin.left,a.top-origin.top)-Math.hypot(b.left-origin.left,b.top-origin.top)).slice(0,24);
    const xs = new Set([origin.left,8,width-box.width-8,...[...hard,...nearby].flatMap(r=>[r.right+12,r.left-box.width-12])]);
    const ys = new Set([origin.top,8,height-box.height-8,...[...hard,...nearby].flatMap(r=>[r.bottom+12,r.top-box.height-12])]);
    const overlap = (pos:{left:number;top:number},r:typeof cards[number],gap=0) => Math.max(0,Math.min(pos.left+box.width,r.right+gap)-Math.max(pos.left,r.left-gap))*Math.max(0,Math.min(pos.top+box.height,r.bottom+gap)-Math.max(pos.top,r.top-gap));
    const candidates = [...xs].flatMap(x=>[...ys].map(y=>clamp(x,y))).filter(pos=>!hard.some(r=>overlap(pos,r,8)))
      .map(pos=>({...pos,overlap:cards.reduce((sum,r)=>sum+overlap(pos,r,4),0),distance:Math.hypot(pos.left-origin.left,pos.top-origin.top)}))
      .sort((a,b)=>a.overlap-b.overlap || a.distance-b.distance);
    const placed = candidates[0];
    element.style.visibility=placed?'visible':'hidden';
    if(placed){element.style.left=`${placed.left}px`;element.style.top=`${placed.top}px`;}
  },[visible,signature,width,height,nodes,ids.join('\n'),revision]);
  if (!visible) return null;
  return <div ref={ref} className="canvas-selection-orb nodrag nopan nowheel" role="group" aria-label={t("所选卡片对话")}
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>
    <button type="button" aria-label={t("还原所选对话")} title={t("还原所选对话")} onClick={onReconstruct}><MessageSquareText size={17}/></button>
    <button type="button" aria-label={t("用所选卡片提问")} title={t("用所选卡片提问")} disabled={!onQuestion} onClick={onQuestion}><MessageCircleQuestion size={17}/></button>
  </div>;
}
