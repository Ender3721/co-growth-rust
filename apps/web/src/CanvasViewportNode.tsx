import {SpeakerGem} from "./agentMarks";
import type {Byline} from "./conversationMarks";
import { Activity, createContext, useContext, memo, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { Handle, Position, useStore, useStoreApi, type Node, type NodeProps, type ReactFlowState } from "@xyflow/react";
import { CanvasOverviewTitle } from "./CanvasOverview";
import { useCanvasDetail } from "./canvasDetailScheduler";
import { CANVAS_OPERATION_IDLE_MS } from "./features/canvas-persistence/model";
import { t } from "./i18n";
import "./CanvasViewportNode.css";

// Keep the current unfinished draft interactive across a search jump. Each
// canvas retains at most one such editor. Other drafts stay in React Activity.
type Notify = (active: boolean) => void;
const DraftActivity = createContext<Notify>(() => {});
const drafts = new WeakMap<ReturnType<typeof useStoreApi>["getState"], Notify>();
export function useCanvasDraftActivity() { return useContext(DraftActivity); }

// Keep every node in React Flow's model for selection, edges, search and layout.
// Only its expensive card subtree sleeps. Activity preserves state after a visit;
// active interactions stay awake; past visits keep state without keeping every
// editor's effects and DOM layout active for the rest of the session.
export function viewportNode<T extends Node>(Card: ComponentType<NodeProps<T>>) {
  const ViewportNode = memo(function ViewportNode(props: NodeProps<T>) {
    const store = useStoreApi();
    const { overview, enqueue } = useCanvasDetail(store);
    const [interacting, setInteracting] = useState(false);
    const [draft, setDraft] = useState(false);
    const key = store.getState;
    const markDraft = useCallback((pending: boolean) => {
      const previous = drafts.get(key);
      if (pending && previous !== setDraft) {
        previous?.(false);
        drafts.set(key, setDraft);
        setDraft(true);
      } else if (!pending && previous === setDraft) {
        drafts.delete(key);
        setDraft(false);
      }
    }, [key]);
    useEffect(() => () => { if (drafts.get(key) === setDraft) drafts.delete(key); }, [key]);
    const seen = useRef(false);
    const data = props.data as {byline?:Byline; node?: {title?:string;content?:string;collapsed?:boolean;height?:number}; virtualize?:boolean; deferFirstDetail?:boolean; editingBody?:boolean;generating?:boolean;readingFileBody?:boolean};
    const opening = data.deferFirstDetail && !data.virtualize && !seen.current;
    const immediate = (!data.virtualize && !opening) || draft || interacting || props.dragging || data.editingBody || data.generating || data.readingFileBody || (props.selected && (!data.virtualize || !overview));
    const requested = useStore(useCallback((state: ReactFlowState) => {
      if (immediate) return "full";
      const node = state.nodeLookup.get(props.id);
      if (!node || !state.width || !state.height) return "outside";
      const [x,y,z] = state.transform, p = node.internals.positionAbsolute;
      const width = node.measured.width || props.width || 340;
      const height = node.measured.height || props.height || (data.node?.collapsed ? 46 : data.node?.height || 240);
      const inView = p.x*z+x < state.width+240 && (p.x+width)*z+x > -240
        && p.y*z+y < state.height+240 && (p.y+height)*z+y > -240;
      if (!inView && !props.selected && !props.dragging) return "outside";
      // At overview zoom nearly every node is in view. Selection still belongs
      // to React Flow; selecting the graph must not wake hundreds of editors.
      return data.virtualize && overview ? "overview" : "full";
    }, [props.id,props.selected,props.dragging,props.width,props.height,immediate,overview,data.virtualize,data.node?.collapsed,data.node?.height]));
    // Dense graphs can fit completely inside the initial viewport. Admit their
    // editors through the same queue as cards reached later by panning.
    const [mode, setMode] = useState(() => (opening || data.virtualize) && !immediate && requested === "full" ? "overview" : requested);
    useEffect(() => {
      if (mode === requested) return;
      if (immediate || requested === "outside" || (mode !== "full" && requested !== "full")) { setMode(requested); return; }
      return enqueue(props.id, () => setMode(requested));
    }, [enqueue,props.id,requested,mode,immediate]);
    const visible = immediate || mode === "full";
    const preview = requested !== "outside";
    seen.current ||= visible;
    useEffect(() => {
      const element = store.getState().domNode?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(props.id)}"]`);
      if (!element) return;
      let frame = 0, composing = false, edited = false, idle = 0;
      const pointers = new Set<number>();
      const retain = () => { cancelAnimationFrame(frame); clearTimeout(idle); setInteracting(true); };
      const changed = () => { edited = true; retain(); };
      const active = () => composing || pointers.size > 0 || element.contains(document.activeElement);
      // Let blur handlers commit title/comment drafts before Activity suspends
      // effects. Unsent questions remain in the same state-preserved subtree.
      const release = () => {
        cancelAnimationFrame(frame);
        clearTimeout(idle);
        frame = requestAnimationFrame(() => {
          if (active()) return;
          if (!edited) { setInteracting(false); return; }
          // Keep the most recent input alive through the editor's idle commit.
          // Ordinary navigation and previously visited cards can sleep immediately.
          idle = window.setTimeout(() => {
            edited = false;
            setInteracting(active());
          }, CANVAS_OPERATION_IDLE_MS);
        });
      };
      const down = (event: PointerEvent) => { pointers.add(event.pointerId); retain(); };
      const up = (event: PointerEvent) => { if (pointers.delete(event.pointerId)) release(); };
      const start = () => { composing = true; retain(); };
      const end = () => { composing = false; release(); };
      const blur = () => { pointers.clear(); release(); };
      element.addEventListener("input",changed,true);
      element.addEventListener("pointerdown",down,true); element.addEventListener("focusin",retain,true); element.addEventListener("focusout",release,true);
      element.addEventListener("compositionstart",start,true); element.addEventListener("compositionend",end,true);
      window.addEventListener("pointerup",up,true); window.addEventListener("pointercancel",up,true); window.addEventListener("blur",blur);
      return () => {
        cancelAnimationFrame(frame); clearTimeout(idle);
        element.removeEventListener("input",changed,true);
        element.removeEventListener("pointerdown",down,true); element.removeEventListener("focusin",retain,true); element.removeEventListener("focusout",release,true);
        element.removeEventListener("compositionstart",start,true); element.removeEventListener("compositionend",end,true);
        window.removeEventListener("pointerup",up,true); window.removeEventListener("pointercancel",up,true); window.removeEventListener("blur",blur);
      };
    }, [store,props.id]);
    const internal=store.getState().nodeLookup.get(props.id);
    const height=internal?.measured.height || props.height || (data.node?.collapsed ? 46 : data.node?.height || 240);
    // .flow-node has a 1px border on each side. Its measured outer height must
    // not become the placeholder content height (that would grow by 2px per measurement).
    // Preserve measured handle locations when the card sleeps, including text handles.
    const handles=useRef(internal?.internals.handleBounds);
    if(internal?.internals.handleBounds){
      const unique=(items:NonNullable<typeof handles.current>["source"])=>items?.filter((h,i,list)=>h.width>0&&h.height>0&&list.findIndex(v=>v.id===h.id&&v.width>0&&v.height>0)===i) ?? null;
      handles.current={source:unique(internal.internals.handleBounds.source),target:unique(internal.internals.handleBounds.target)};
    }
    return <>
      {!visible && <div data-canvas-viewport-placeholder={props.id} data-canvas-node-overview={preview ? props.id : undefined}
        className={preview ? `canvas-node-overview${data.byline?.from ? " speaker-card" : ""}${data.node?.collapsed ? " is-collapsed" : ""}` : undefined}
        aria-hidden={!preview} style={{...{"--speaker-color":data.byline?.from?.color},height:Math.max(0,height-2),width:"100%",pointerEvents:preview ? "auto" : "none"}}>
        {preview && <><strong>{data.node?.title || t("未命名卡片")}</strong>
          {!data.node?.collapsed && <p>{data.node?.content?.slice(0,180)}</p>}
          {data.byline?.from&&<span className="speaker-pin" aria-hidden="true"><SpeakerGem person={data.byline.from}/></span>}
          <CanvasOverviewTitle id={props.id} title={data.node?.title || ""}/></>}
        {handles.current ? (["source","target"] as const).flatMap(type=>(handles.current?.[type]||[]).map((handle,index)=><Handle key={type+index} id={handle.id ?? undefined} type={type} position={handle.position} isConnectable={false}
          style={{left:handle.x-1,top:handle.y-1,width:handle.width,height:handle.height,transform:"none",visibility:"hidden"}}/>)) : <>
          <Handle type="target" position={Position.Left}/><Handle type="source" position={Position.Right}/>
          <Handle id="top" type="target" position={Position.Top}/><Handle id="bottom" type="source" position={Position.Bottom}/>
        </>}
      </div>}
      {seen.current && <Activity mode={visible ? "visible" : "hidden"}><DraftActivity.Provider value={markDraft}><Card {...props}/></DraftActivity.Provider></Activity>}
    </>;
  });
  // Keep the same state-preserving boundary from the first render. Eligibility
  // must follow the current graph size, including existing cards when a small
  // canvas grows. Swapping a direct Card for a boundary would discard drafts.
  return ViewportNode;
}
