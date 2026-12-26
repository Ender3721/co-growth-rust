import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, ArrowLeft, Link2, Plus, Redo2, Trash2, Undo2, Unplug } from "lucide-react";
import { LINKED_RELATION_LABEL_LIMIT } from "@co-growth/contracts/graph";
import { CardMedia } from "../../CardMedia";
import { MarkdownContent } from "../../MarkdownContent";
import { useChildToParentArrows } from "../../graphArrowPreference";
import { useShortcutActions } from "../../keyboardShortcuts";
import { t, useUiLanguage } from "../../i18n";
import { UI } from "../presentation";
import { linkedActions, type GraphSnapshot, type LinkedActions } from "../linked-actions";
import { NodeFields, type GraphEditorProps } from "../linked-fields";
import "./outline.css";

export type { GraphEditorProps } from "../linked-fields";

// This editor never runs layout or writes the diagram's zoom and coordinates.
export function GraphEditor({actions=linkedActions,nodes,edges,selected,onSelect,onChange,onError,
  disabled,extraFields,initialView,onViewChange,shortcutRoot}:GraphEditorProps) {
  useUiLanguage();
  const root = useRef<HTMLDivElement>(null);
  const [history] = useState(actions.createHistory);
  const [target,setTarget] = useState("");
  const [preview,setPreview] = useState(false);
  const cards = useMemo(()=>new Map(nodes.map(n=>[n.id,n])),[nodes]);
  const current = cards.get(selected) || nodes[0];
  const id = current?.id;
  const related = edges.filter(e=>e.source===id || e.target===id);
  const neighbors = new Set(related.flatMap(e=>[e.source,e.target]));
  const options = nodes.filter(n=>n.id!==id && !neighbors.has(n.id));
  const next = options.find(n=>n.id===target);
  const connected = useMemo(()=>actions.connected(nodes,edges),[actions,nodes,edges]);
  const childToParent = useChildToParentArrows();

  useEffect(()=>{
    if (id) {
      root.current?.querySelector(".linked-outline-list [aria-current=true]")?.scrollIntoView({block:"nearest",inline:"nearest"});
      onViewChange?.({...initialView,selected:id});
    }
  },[id,initialView,onViewChange]);
  function choose(node:string) {
    setTarget("");
    onSelect(node);
  }
  function emit(change:GraphSnapshot, selection?:string) {
    onChange(change.nodes,change.edges);
    if (selection || !change.nodes.some(n=>n.id===id)) choose(selection || change.nodes[0]?.id || "");
  }
  function edit(command:Parameters<LinkedActions["edit"]>[1]) {
    if (disabled) return;
    const before = {nodes,edges};
    const after = actions.edit(before,command);
    if (after.reason) {
      onError(after.reason==="duplicate" ? t("这两个节点已经相连。") : t("无法更改连接，请检查节点和连线数量。"));
      return;
    }
    if (after.nodes===nodes && after.edges===edges) return;
    if (command.type!=="update") history.remember(before);
    emit(after,after.selection);
    if (command.type==="child") setPreview(false);
  }
  function replay(which:"undo"|"redo") {
    if (disabled) return;
    const change = history[which]({nodes,edges});
    if (change) emit(change);
  }
  const child = ()=>edit({type:"child",parent:id,title:t("新卡片"),content:t("在这里写入内容")});
  const remove = ()=>edit({type:"removeNode",node:id});
  useShortcutActions(shortcutRoot ?? root,{
    "linked.undo":disabled ? undefined : ()=>replay("undo"),
    "linked.redo":disabled ? undefined : ()=>replay("redo"),
    "linked.delete":disabled || !current || nodes.length<=1 ? undefined : remove,
    "linked.child":disabled || !current ? undefined : child,
  });
  if (!current) return null;
  const reading = disabled || preview || !!current.card_id;
  return <div ref={root} className="linked-outline" aria-label={t("联图列表编辑器")}>
    <nav className="linked-outline-list" aria-label={t("联图节点")}>
      <UI.Heading>{t("节点")} <UI.Note>{nodes.length}</UI.Note></UI.Heading>
      {nodes.map((n,i)=><UI.Button type="button" key={n.id} aria-current={n.id===id} onClick={()=>choose(n.id)}>
        <UI.Note>{String(i+1).padStart(2,"0")}</UI.Note><span>{n.title || t("未命名")}</span>
      </UI.Button>)}
    </nav>
    <section className="linked-outline-detail" aria-label={t("节点详情")}>
      <div className="linked-outline-bar">
        <UI.Note className={connected?"":"is-disconnected"} role="status">{connected?t("{0} 个节点 · 连通",nodes.length):t("存在断开的节点，连通后可保存")}</UI.Note>
        {!disabled && <>
          <UI.Button className="secondary-button inline" disabled={nodes.length>=100||edges.length>=200} onClick={child}><Plus size={16}/>{t("延伸节点")}</UI.Button>
          <UI.Button className="icon-button" aria-label={t("删除节点")} title={t("删除节点")} disabled={nodes.length<=1} onClick={remove}><Trash2 size={16}/></UI.Button>
          <UI.Button className="icon-button" aria-label={t("撤销结构调整")} title={t("撤销结构调整")} disabled={!history.canUndo} onClick={()=>replay("undo")}><Undo2 size={16}/></UI.Button>
          <UI.Button className="icon-button" aria-label={t("重做结构调整")} title={t("重做结构调整")} disabled={!history.canRedo} onClick={()=>replay("redo")}><Redo2 size={16}/></UI.Button>
        </>}
      </div>
      <div className="linked-outline-sheet">
        <div className="linked-outline-bar"><UI.Heading>{t("与此节点的连线")} <UI.Note>{related.length}</UI.Note></UI.Heading>
          {!disabled && options.length>0 && <>
            <select aria-label={t("连接到节点")} value={next?.id||""} onChange={e=>setTarget(e.target.value)}>
              <option value="">{t("连接到节点")}</option>{options.map(n=><option key={n.id} value={n.id}>{n.title}</option>)}
            </select>
            <UI.Button className="secondary-button inline" disabled={!next || edges.length>=200} onClick={()=>{if(next) edit({type:"connect",source:id,target:next.id});setTarget("");}}><Link2 size={16}/>{t("连接")}</UI.Button>
          </>}
        </div>
        {related.map(edge=>{
          const source = edge.source===id;
          const other = cards.get(source?edge.target:edge.source);
          if (!other) return null;
          const Arrow = edge.directed===false ? ArrowLeftRight : source!==childToParent ? ArrowRight : ArrowLeft;
          const direction = edge.directed===false ? t("无向") : source ? t("下级") : t("上级");
          return <div className="linked-outline-relation" key={edge.id}>
            <UI.Button className="text-button" onClick={()=>choose(other.id)}><Arrow size={16} aria-label={direction}/><span>{other.title}</span></UI.Button>
            {disabled ? <UI.Note>{edge.label}</UI.Note> : <>
              <input aria-label={t("关系名称")} placeholder={t("关系名称")} maxLength={LINKED_RELATION_LABEL_LIMIT}
                key={edge.id+":"+edge.label} defaultValue={edge.label||""} onBlur={e=>edit({type:"relation",edge:edge.id,action:{label:e.target.value}})}
                onKeyDown={e=>{if(e.key==="Enter") e.currentTarget.blur();}}/>
              <UI.Button className="text-button" disabled={edge.directed===false} onClick={()=>edit({type:"relation",edge:edge.id,action:"reverse"})}>{t("反向")}</UI.Button>
              <UI.Button className="text-button" onClick={()=>edit({type:"relation",edge:edge.id,action:"toggle-directed"})}>{edge.directed===false?t("设为有向"):t("设为无向")}</UI.Button>
              <UI.Button className="icon-button" aria-label={t("断开连线")} title={t("断开连线")} onClick={()=>edit({type:"disconnect",edge:edge.id})}><Unplug size={16}/></UI.Button>
            </>}
          </div>;
        })}
        <div className="linked-outline-bar"><UI.Heading>{t("卡片内容")}</UI.Heading>
          {!disabled && !current.card_id && <UI.Button className="text-button" onClick={()=>setPreview(v=>!v)}>{preview?t("编辑"):t("预览")}</UI.Button>}
        </div>
        {extraFields}
        {reading ? <article className="linked-outline-reading">
          <UI.Heading>{current.title}</UI.Heading>
          {current.card_id && <UI.Note>{t("收藏卡片请到卡片库编辑。")}</UI.Note>}
          {current.summary && current.content && <UI.Body>{current.summary}</UI.Body>}
          <MarkdownContent content={current.content || current.summary} media={current.media}/>
          <CardMedia media={current.media} content={current.content || current.summary} previewImages/>
          {!!current.tags.length && <UI.Note>{current.tags.join(" · ")}</UI.Note>}
        </article> : <div className="linked-outline-fields">
          <NodeFields node={current} disabled={disabled} updateNode={patch=>edit({type:"update",node:id,patch})}/>
        </div>}
      </div>
    </section>
  </div>;
}
