import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type MouseEvent} from "react";
import {useReactFlow,useStore} from "@xyflow/react";
import {Focus,Hand,MousePointer2,Pencil,Plus,Search,SlidersHorizontal} from "lucide-react";
import type {CanvasHost} from "../../features/canvas-workspace";
import {t} from "../../i18n";
import "./touchTools.css";

const query="(max-width:960px), (max-height:520px) and (max-width:1180px)";
export function compactDocument(){return matchMedia(query).matches;}
function subscribe(notify:()=>void){
  const media=matchMedia(query);
  media.addEventListener("change",notify);
  return ()=>media.removeEventListener("change",notify);
}
type Panel="file"|"draw"|"view";
type Actions=Parameters<NonNullable<NonNullable<CanvasHost["file"]>["touchBar"]>>[0];
const panels={
  file:".cg-file-actions",
  draw:".canvas-left-dock",
  view:".canvas-right-dock"
};

export function useDocumentTools(){
  const compact=useSyncExternalStore(subscribe,compactDocument);
  const [panel,show]=useState<Panel>();
  const root=useRef<HTMLElement>(null);
  const returnTo=useRef<HTMLButtonElement>(null);
  const closeSearch=useRef<(()=>void)|null>(null);
  function dismiss(){
    if(closeSearch.current){closeSearch.current();return true;}
    if(!panel)return false;
    show(undefined);
    returnTo.current?.focus({preventScroll:true});
    return true;
  }
  function toggle(next:Panel,event:MouseEvent<HTMLButtonElement>){
    returnTo.current=event.currentTarget;
    show(panel===next?undefined:next);
    if(panel!==next&&!event.detail)requestAnimationFrame(()=>{
      root.current?.querySelector<HTMLElement>(panels[next]+" button:not(:disabled)")?.focus({preventScroll:true});
    });
  }
  useEffect(()=>{if(!compact)show(undefined);},[compact]);
  useEffect(()=>{
    if(!compact||!panel)return;
    const current=panels[panel];
    function outside(event:PointerEvent){
      if(!(event.target instanceof Element)||event.target.closest("dialog,[role=dialog],.cg-touch-bar,.cg-file-more,.canvas-editor-toolbar,.react-flow__controls"))return;
      if(event.target.closest(current+",.drawing-floating-panel"))return;
      show(undefined);
    }
    function escape(event:KeyboardEvent){
      if(event.key==="Escape"&&!event.isComposing&&!event.defaultPrevented&&!document.querySelector("dialog[open]")){
        event.preventDefault();dismiss();
      }
    }
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("keydown",escape);
    };
  },[compact,panel]);
  return {root,compact,panel,show,toggle,dismiss,closeSearch};
}

type Tools=ReturnType<typeof useDocumentTools>;
export function TouchBar({tools,actions}:{tools:Tools;actions:Actions}){
  const {mode,choose,create,searching,search}=actions;
  const {panel,show,toggle,root,closeSearch}=tools;
  const flow=useReactFlow();
  const width=useStore(state=>state.width);
  const previous=useRef(width);
  const fit=()=>void flow.fitView({padding:.2,maxZoom:1.15});
  // A keyboard can change only the available height. Refitting then would
  // displace the cursor and lose the zoom selected for editing.
  useLayoutEffect(()=>{
    const before=previous.current;
    previous.current=width;
    if(!before||!width||Math.abs(width-before)<64)return;
    const frame=requestAnimationFrame(fit);
    return ()=>cancelAnimationFrame(frame);
  },[width]);
  const find=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    if(!searching)return;
    show(undefined);
    function outside(e:PointerEvent){
      if(e.target instanceof Element&&!e.target.closest(".canvas-editor-toolbar,.cg-touch-search"))search(false);
    }
    closeSearch.current=()=>{search(false);find.current?.focus({preventScroll:true});};
    function escape(e:KeyboardEvent){
      if(e.key==="Escape"&&!e.isComposing&&!e.defaultPrevented&&!document.querySelector("dialog[open]")){
        e.preventDefault();closeSearch.current?.();
      }
    }
    const current=root.current;
    document.addEventListener("pointerdown",outside,true);
    current?.addEventListener("keydown",escape,true);
    return ()=>{
      closeSearch.current=null;
      document.removeEventListener("pointerdown",outside,true);
      current?.removeEventListener("keydown",escape,true);
    };
  },[searching,root,show,search,closeSearch]);
  const drawing=mode==="draw";
  function close(){show(undefined);search(false);}
  return <nav className="cg-touch-bar" aria-label={t("画布工具")}>
    <button aria-label={t("新建卡片")} onClick={()=>{close();choose("select");create();}}><Plus/><span>{t("新卡")}</span></button>
    <button aria-label={drawing?t("框选卡片"):t("拖动画布")} aria-pressed={mode==="pan"}
      onClick={()=>{close();choose(mode==="select"?"pan":"select");}}>
      {drawing?<MousePointer2/>:<Hand/>}<span>{drawing?t("选择"):t("移动")}</span>
    </button>
    <button aria-label={t("绘写工具")} aria-expanded={panel==="draw"} aria-pressed={mode==="draw"}
      onClick={e=>{search(false);toggle("draw",e);}}><Pencil/><span>{t("绘写")}</span></button>
    <button ref={find} className="cg-touch-search" aria-label={t("在画布中查找")} aria-expanded={searching}
      onClick={()=>{show(undefined);search(!searching);}}><Search/><span>{t("搜索")}</span></button>
    <button aria-expanded={panel==="view"} onClick={e=>{search(false);toggle("view",e);}}>
      <SlidersHorizontal/><span>{t("视图")}</span>
    </button>
    <button aria-label={t("适应画布")} onClick={()=>{close();fit();}}><Focus/><span>{t("全图")}</span></button>
  </nav>;
}
