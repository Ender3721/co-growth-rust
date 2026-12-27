import { useLayoutEffect, useRef, type CSSProperties } from "react";
import {createPortal} from "react-dom";
import {CANVAS_RELATION_LABEL_LIMIT,type CanvasEdge} from "@co-growth/contracts/graph";
import { EdgeLabelRenderer, EdgeText } from "@xyflow/react";
import { ArrowLeftRight, ArrowRight, Minus } from "lucide-react";
import { CanvasContextMenuSurface } from "./CanvasContextMenuSurface";
import { t } from "./i18n";
import type { RelationAction } from "./graphRelation";
import "./graphRelation.css";

export type RelationLabelActions = {
  inspect?: boolean;
  editing: boolean;
  start(id: string): void;
  finish(id: string, label?: string, description?:string): void;
  description?:string;
  register?(key: string, commit: (() => void) | null): void;
};

type LabelProps = { id: string; x: number; y: number; label: string; limit: number; labelStyle?: CSSProperties; actions?: RelationLabelActions; maxWidth?: number };

function RelationInput({ id, x, y, label, limit, actions }: LabelProps & { actions: RelationLabelActions }) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const finish = useRef(actions.finish);
  finish.current = actions.finish;
  function close(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    finish.current(id, save ? input.current?.value.trim() : undefined);
  }
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    actions.register?.(`relation:${id}`, () => close(true));
    return () => actions.register?.(`relation:${id}`, null);
  }, [id, actions.register]);
  return <EdgeLabelRenderer><input ref={input} className="graph-relation-input nodrag nopan nokey"
    aria-label={t("关系描述")} defaultValue={label} maxLength={limit}
    style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}
    onBlur={() => close(true)} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); close(event.key === "Enter");
      }
    }}/></EdgeLabelRenderer>;
}

export function RelationDialog({edge,from,to,creating,finish:onFinish,register}:{
  edge:CanvasEdge;from:string;to:string;creating:boolean;
  finish:RelationLabelActions["finish"];register:RelationLabelActions["register"];
}){
  const {id,label,description}=edge;
  const dialog=useRef<HTMLDialogElement>(null),name=useRef<HTMLInputElement>(null),note=useRef<HTMLTextAreaElement>(null);
  const finished=useRef(false);
  const title=creating?t("新建关系"):t("编辑关系");
  function finish(apply:boolean){
    if(finished.current)return;
    finished.current=true;
    const value=note.current!.value;
    const original=description?.replace(/\r\n?/g,"\n")??"";
    const input=name.current!.value;
    const next=input===label.replace(/[\r\n]/g,"")?label:input.trim();
    onFinish(id,apply?next:undefined,apply&&value!==original?value:undefined);
  }
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    name.current!.focus({preventScroll:true});name.current!.select();
    register?.("relation:"+id,()=>finish(true));
    return ()=>{register?.("relation:"+id,null);el.close();};
  },[register,id]);
  return createPortal(<dialog ref={dialog} className="graph-relation-dialog nopan nodrag nokey" aria-label={title}
    onCancel={event=>{event.preventDefault();finish(false);}} onPointerDown={e=>e.stopPropagation()}
    onKeyDown={event=>{
      event.stopPropagation();
      if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
      if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)){event.preventDefault();finish(true);}
    }}>
    <form onSubmit={event=>{event.preventDefault();finish(true);}}>
      <h2>{title}</h2>
      <div className="graph-relation-ends"><span title={from}>{from}</span><b>{edge.directed===false?"—":"→"}</b><span title={to}>{to}</span></div>
      <label>{t("关系名称")}<input ref={name} className="graph-relation-input" defaultValue={label} maxLength={CANVAS_RELATION_LABEL_LIMIT} placeholder={t("关联")}/></label>
      <label>{t("关系说明")}<textarea ref={note} rows={4} defaultValue={description} placeholder={t("可选，只说明这一条关系")}/></label>
      <footer><button type="button" onClick={()=>finish(false)}>{t("取消")}</button>
        <button type="submit">{t("完成")}</button></footer>
    </form>
  </dialog>,document.body);
}

function shortLabel(text:string,width?:number){
  if(!width)return text;
  let length=0,head="";
  for(const c of text){
    length+=c.codePointAt(0)!>255?12:7;
    if(length>width-10)return head+"…";
    head+=c;
  }
  return text;
}

export function RelationLabel(props: LabelProps) {
  const { id, x, y, label, labelStyle, actions } = props;
  if (actions?.editing) return <RelationInput {...props} actions={actions}/>;
  if (!actions) return <EdgeText x={x} y={y} label={shortLabel(label,props.maxWidth)} labelStyle={labelStyle}/>;
  const text = label || t("关联");
  const visible=shortLabel(text,props.maxWidth);
  return <g>{(actions.description||visible!==text)&&<title>{[text,actions.description].filter(Boolean).join("\n")}</title>}
    <EdgeText x={x} y={y} label={visible} labelStyle={labelStyle} className="graph-relation-label nodrag nopan"
    role="button" tabIndex={0} aria-label={actions.inspect?t("查看关系 {0}",text):t("编辑关系描述：{0}", text)}
    onClick={event => { event.stopPropagation(); actions.start(id); }}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); actions.start(id); }
    }}/></g>;
}

export function RelationMenu({ x, y, directed, onAction, onClose }: {
  x: number; y: number; directed?: boolean; onAction(action: RelationAction): void; onClose(): void;
}) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !content.current?.closest('[role="menu"]')?.contains(event.target)) onClose();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  return <CanvasContextMenuSurface x={x} y={y} label={t("关系线操作")}>
    <div ref={content} className="graph-relation-menu">
      {directed !== false && <button role="menuitem" onClick={() => onAction("reverse")}><ArrowLeftRight size={15}/>{t("切换指向")}</button>}
      <button role="menuitem" onClick={() => onAction("toggle-directed")}>
        {directed === false ? <ArrowRight size={15}/> : <Minus size={15}/>}
        {directed === false ? t("切换为有向关系") : t("切换为无向关系")}
      </button>
    </div>
  </CanvasContextMenuSurface>;
}
