import { memo, useCallback, useEffect, useRef, useState } from "react";
import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { RotateCcw } from "lucide-react";
import { CanvasOverviewTitle } from "./CanvasOverview";
import { conciseOf, type ConciseCardPatch } from "./canvasPresentation";
import type { CanvasNode } from "./types";

type Bounds={x:number;y:number;width:number;height:number};
type Data={
  node:CanvasNode;readOnly:boolean;editingBody:boolean;bodyEditRequest:number;
  onEditBody:(id:string)=>void;onFinishBodyEdit:(id:string)=>void;
  onUpdateConcise:(id:string,patch:ConciseCardPatch)=>void;
  onRestoreConcise:(id:string)=>void;
  onResizeStart:(id:string,bounds:Bounds)=>void;onResize:(id:string,bounds:Bounds)=>void;
  onResizeEnd:(id:string,bounds:Bounds,layout:null)=>void;
  onEditingActivity:()=>void;onRegisterEditorCommit:(id:string,commit:(()=>void)|null)=>void;
};

export const CanvasConciseCard=memo(function CanvasConciseCard({data,selected,width,height}:NodeProps<Node<Data>>){
  const concise=conciseOf(data.node)!;
  const [draft,setDraft]=useState(concise.summary);
  const value=useRef(draft),changed=useRef(false),composing=useRef(false),finishRequested=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null),editor=useRef<HTMLTextAreaElement>(null),latest=useRef(data);
  latest.current=data;
  const clearTimer=()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;};
  const commit=useCallback(()=>{
    clearTimer();const current=latest.current;
    if(composing.current)return;
    current.onRegisterEditorCommit(current.node.id,null);
    if(!changed.current||current.readOnly)return;
    changed.current=false;current.onUpdateConcise(current.node.id,{summary:value.current});
  },[]);
  const finish=useCallback(()=>{
    if(composing.current){finishRequested.current=true;return;}
    finishRequested.current=false;commit();latest.current.onFinishBodyEdit(latest.current.node.id);
  },[commit]);
  const schedule=()=>{clearTimer();timer.current=setTimeout(commit,750);};
  useEffect(()=>{if(!changed.current){value.current=concise.summary;setDraft(concise.summary);}},[data.node.id,concise.summary]);
  useEffect(()=>{
    if(data.readOnly){clearTimer();changed.current=false;value.current=concise.summary;setDraft(concise.summary);data.onRegisterEditorCommit(data.node.id,null);}
  },[data.readOnly,data.node.id,data.onRegisterEditorCommit,concise.summary]);
  useEffect(()=>{if(data.editingBody&&!data.readOnly)editor.current?.focus({preventScroll:true});},[data.editingBody,data.bodyEditRequest,data.readOnly]);
  useEffect(()=>()=>{clearTimer();latest.current.onRegisterEditorCommit(latest.current.node.id,null);},[]);
  return <section className={`canvas-concise-card nopan${data.editingBody&&!data.readOnly?" is-editing":""}`}>
    <NodeResizer isVisible={Boolean(selected&&!data.readOnly)} minWidth={100} minHeight={40} maxWidth={3000} maxHeight={5000}
      onResizeStart={(_,bounds)=>latest.current.onResizeStart(latest.current.node.id,bounds)}
      onResize={(_,bounds)=>latest.current.onResize(latest.current.node.id,bounds)}
      onResizeEnd={(_,bounds)=>latest.current.onResizeEnd(latest.current.node.id,bounds,null)}/>
    <span className="canvas-concise-drag" title="拖动标注">⋮⋮</span>
    {data.editingBody&&!data.readOnly&&<button type="button" className="canvas-concise-restore nodrag" title="还原原卡" aria-label="还原原卡"
      onPointerDown={event=>{event.preventDefault();event.stopPropagation();}}
      onClick={event=>{event.stopPropagation();if(!composing.current)data.onRestoreConcise(data.node.id);}}><RotateCcw size={15}/></button>}
    <textarea ref={editor} className="canvas-concise-text nodrag nowheel" aria-label="简洁标注正文" value={draft}
      readOnly={data.readOnly||!data.editingBody} placeholder={data.readOnly?undefined:"输入标注"} spellCheck={false}
      onClick={event=>{event.stopPropagation();if(!data.readOnly)data.onEditBody(data.node.id);}}
      onFocus={()=>{if(!data.readOnly&&!data.editingBody)data.onEditBody(data.node.id);}}
      onChange={event=>{if(data.readOnly)return;value.current=event.target.value;setDraft(value.current);changed.current=true;data.onEditingActivity();data.onRegisterEditorCommit(data.node.id,commit);if(!composing.current)schedule();}}
      onCompositionStart={()=>{composing.current=true;clearTimer();}}
      onCompositionEnd={()=>{composing.current=false;if(finishRequested.current)finish();else if(changed.current)schedule();}}
      onBlur={finish} onKeyDown={event=>{if(event.key==="Escape"&&!event.nativeEvent.isComposing){event.preventDefault();event.stopPropagation();finish();editor.current?.blur();}}}/>
    <CanvasOverviewTitle title={data.node.title || draft} width={width} height={height} />
  </section>;
});
