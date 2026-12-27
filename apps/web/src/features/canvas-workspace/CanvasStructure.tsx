import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Copy, Crosshair, Layers3, Link2, Network, X } from "lucide-react";
import type { CanvasHierarchy, CanvasLinkedGraph } from "../graph-structure";
import { CopyReference, describeObjects, objectLabel, openReference } from "../object-relations";
import { ObjectLibrary, ObjectActions, PlacementSharing, type PlacementAccess, type PlacementTarget, useSpaceFavorites } from "../space-objects";
import { UI } from "../presentation";
import { t, useUiLanguage } from "../../i18n";
import type { CanvasNode } from "../../types";
import "./canvasStructure.css";

type Props = {
  canvasId: string;
  objectId?: string;
  objectLinked?:boolean;
  teamId?: string;
  privateView: boolean;
  prepareObjects?:(previewOnly?:boolean)=>Promise<number>;
  canStar?: boolean;
  libraryAccess?:boolean;
  placementAccess?:PlacementAccess;
  localFile?:boolean;
  enabled?:(key:string)=>boolean;
  structure: CanvasHierarchy;
  collected: ReadonlyMap<string, string>;
  title: string;
  groupTitle: (graph: CanvasLinkedGraph) => string;
  locate: (ids: string[]) => void;
  editable?: boolean;
  registered?: boolean;
  merge?: (edgeId:string,target:string)=>void;
  copyRelations?:(container:HTMLElement)=>Promise<void>;
};

export function CanvasStructure({ canvasId, objectId=canvasId, objectLinked, teamId, privateView, canStar=true, placementAccess, libraryAccess, localFile, enabled, prepareObjects, structure, collected, title, groupTitle, locate, editable=false, registered, merge, copyRelations }: Props) {
  useUiLanguage();
  const [open, setOpen] = useState(false);
  const [library,setLibrary]=useState(false);
  const [sharing,setSharing]=useState<PlacementTarget>();
  const [copyResult,report]=useState("");
  const space=privateView && teamId || undefined;
  const favorites=useSpaceFavorites(space,canvasId,open&&canStar);
  const canShare=!!space&&editable&&!!prepareObjects&&(!!placementAccess||!enabled||enabled("object.links"));
  const actions=(id:string|undefined,kind:PlacementTarget["kind"],label:string,placement?:string,linked?:boolean)=>space&&id?<>
    {canShare&&placement&&<UI.Button type="button" className="sharing-open" aria-haspopup="dialog"
      data-linked={linked} title={t("同步 / 副本")} aria-description={linked===undefined?undefined:linked?t("同步"):t("副本")}
      aria-label={t("同步 / 副本 · {0}「{1}」",objectLabel(kind),label)}
      onClick={()=>setSharing({id,kind,placement,label})}>
        {linked===undefined?t("同步 / 副本"):linked?<><Link2 size={14}/>{t("同步")}</>:<><Copy size={14}/>{t("副本")}</>}
      </UI.Button>}
    {!canStar?<CopyReference compact owner={{kind,id,teamId:space,library:true}} title={label}/>:
      <ObjectActions id={id} title={label} kind={kind} teamId={space} editable={editable} favorites={favorites}/>}
  </>:null;
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal(); }, [open]);
  const { cards, graphs, standalone, objects } = structure;
  const index = useMemo(()=>open ? describeObjects(
    {kind:"canvas",id:objectId,teamId},
    [...cards.values()].map(n=>({node:n.id,source:n.cardId,collection:n.collectionCardId,
      personal:collected.get(n.id),content:n.content,summary:n.subtitle})),
    graphs.map(graph=>[...graph.nodeIds]),location.href
  ) : null,[open,cards,graphs,objectId,teamId,collected]);
  function show(ids: string[]) {
    dialog.current?.close();
    locate(ids);
  }
  const name = (node: CanvasNode) => node.title.trim() || t("未命名卡片");
  function endpoint({node, graph}: CanvasHierarchy["relations"][number]["from"]) {
    const label = name(node);
    if (!graph) return label;
    const title = groupTitle(graph);
    return title === label ? title : title + " / " + label;
  }
  const row = (node: CanvasNode) => {
    const id=node.identity?.card.id;
    const saved = id ? favorites.ids.has(id) : index?.saved.has(node.id);
    return <li className="space-row" key={node.id}><UI.Button type="button" className="outline-node" onClick={() => show([node.id])}>
      <i data-collected={saved}/><span>{name(node)}</span>
      <UI.Note>{saved ? t("已收藏") : id ? t("已入库") : t("仅在画布")}</UI.Note><Crosshair size={15}/>
    </UI.Button>{actions(id,"card",name(node),node.id,node.identity?.card.linked)}</li>;
  };
  return <>
    <UI.Button type="button" className="canvas-outline-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Layers3 size={16}/>{t("画布结构")}
    </UI.Button>
    {index && createPortal(<dialog className="canvas-outline" aria-labelledby="canvas-outline-title"
      ref={dialog}
      onClose={() => {setSharing(undefined);setOpen(false);setLibrary(false);report("");}} onKeyDown={event => event.stopPropagation()}>
      <header>
        <div><UI.Note>{t("画布 · 整图")}</UI.Note><UI.Heading id="canvas-outline-title">{title}</UI.Heading></div>
        <UI.Button type="button" className="icon-button" aria-label={t("关闭")} onClick={() => dialog.current?.close()}><X size={18}/></UI.Button>
      </header>
      <div className="outline-summary">
        <UI.Body>{t("{0} 个联图", graphs.length)}</UI.Body>
        <UI.Body>{t("{0} 张卡片", cards.size)}</UI.Body>
        {copyRelations&&<UI.Button type="button" className="secondary-button inline" onClick={async()=>{
          try{await copyRelations(dialog.current!);report(t("已复制"));}catch{report(t("复制失败，请重试。"));}
        }}><Copy size={15}/>{t("复制关系描述")}</UI.Button>}
        {copyResult&&<UI.Note role="status">{copyResult}</UI.Note>}
        {canStar && <UI.Note>{t("已收藏 {0} 张", registered ? new Set([...cards.values()].map(n=>n.identity?.card.id).filter(id=>id&&favorites.ids.has(id))).size : index.projection.collected)}</UI.Note>}
        {registered ? actions(objectId,"canvas",title,canvasId,objectLinked) : privateView && <CopyReference owner={index.projection.owner} title={title}/>}
      </div>
      {space && <nav className="space-switch">
        <UI.Button type="button" aria-pressed={!library} onClick={()=>setLibrary(false)}>{t("当前画布")}</UI.Button>
        {(canStar||libraryAccess) && <UI.Button type="button" aria-pressed={library} onClick={()=>setLibrary(true)}>{canStar?t("空间库与收藏"):t("空间对象库")}</UI.Button>}
      </nav>}
      {favorites.error && <UI.Note role="alert">{favorites.error}</UI.Note>}
      <div className="outline-content">
        {(canStar||libraryAccess) && library && space ? <ObjectLibrary enabled={enabled} key={space+canStar} prepare={placementAccess?undefined:prepareObjects} teamId={space} canvasId={canvasId} editable={editable}
          favorites={favorites} locate={show} close={()=>dialog.current?.close()}/> : <>
        {graphs.map(graph => <section key={graph.representative.id}>
          <details>
            <summary><ChevronRight size={16}/><Network size={17}/><strong>{groupTitle(graph)}</strong>
              <UI.Note>{t("{0} 张卡片", graph.cardCount)} · {t("{0} 条连线", graph.edges.length)}</UI.Note>
            </summary>
            <ul>{graph.cards.map(row)}</ul>
            <div className="space-row"><UI.Button type="button" className="outline-locate" onClick={() => show(graph.cards.map(node => node.id))}>
              <Crosshair size={16}/>{t("定位整个联图")}
            </UI.Button>{actions(graph.identity?.id,"graph",groupTitle(graph),graph.identity?.placement,graph.identity?.linked)}</div>
            <ul className="outline-relations">{graph.edges.map(edge => <li key={edge.id}>
              <UI.Note as="span">{name(cards.get(edge.source)!)} {edge.directed === false ? "—" : "→"} {name(cards.get(edge.target)!)}</UI.Note>
              {edge.label && <UI.Note>{edge.label}</UI.Note>}
              {edge.description&&<UI.Note as="p">{edge.description}</UI.Note>}
            </li>)}</ul>
          </details>
        </section>)}
        {standalone.length > 0 && <section className="outline-single">
          <UI.Body as="strong">{t("未连线的卡片")} · {standalone.length}</UI.Body>
          <ul>{standalone.map(row)}</ul>
        </section>}
        {!cards.size && <UI.Body>{t("这张画布还没有卡片。")}</UI.Body>}
        {!!index.repeated.length && <section>
          <details>
            <summary><ChevronRight size={16}/><Layers3 size={17}/><strong>{t("同一卡片的多个位置")}</strong>
              <UI.Note>{t("{0} 张卡片",index.repeated.length)}</UI.Note>
            </summary>
            <ul>{index.repeated.map(ids=><li key={ids[0]}>
              <UI.Button type="button" className="outline-node" onClick={()=>show(ids)}>
                <Crosshair size={15}/><span>{name(cards.get(ids[0])!)}</span><UI.Note>{t("{0} 个位置",ids.length)}</UI.Note>
              </UI.Button>
            </li>)}</ul>
          </details>
        </section>}
        {!!index.references.length && <section>
          <details>
            <summary><ChevronRight size={16}/><Network size={17}/><strong>{t("正文引用")}</strong>
              <UI.Note>{index.references.length}</UI.Note>
            </summary>
            <ul className="outline-reference">{index.references.map(({node,target,label},i)=><li key={i}>
              {node && <UI.Button type="button" title={t("定位来源卡片")} onClick={()=>show([node])}>
                <Crosshair size={15}/>{name(cards.get(node)!)}
              </UI.Button>}
              <span aria-hidden="true">→</span>
              <UI.Button type="button" disabled={!privateView} onClick={()=>{dialog.current?.close();openReference(target);}}>
                <UI.Note>{objectLabel(target.kind)}</UI.Note>{label}
              </UI.Button>
            </li>)}</ul>
          </details>
        </section>}
        {!!structure.relations.length && <section>
          <details>
            <summary><ChevronRight size={16}/><Layers3 size={17}/><strong>{t("画布层关系")}</strong>
              <UI.Note>{t("{0} 个图形或标注",objects.size)}</UI.Note>
            </summary>
            <ul className="outline-relations">{structure.relations.map((link,i) => <li key={i}>
              <UI.Note as="span">{endpoint(link.from)} {link.kind==="edge" && link.edge.directed!==false ? "→" : "—"} {endpoint(link.to)}</UI.Note>
              <UI.Note>{link.kind==="edge" ? link.edge.label || t("连线") : link.kind==="drawing" ? t("同组图形") : t("标注")}</UI.Note>
              {link.kind==="edge" && merge && editable && link.from.graph?.identity && link.to.graph?.identity
                && link.from.graph.identity.id!==link.to.graph.identity.id &&
                <UI.Button type="button" className="outline-merge" onClick={()=>{
                  const to=link.to.graph!.identity!;
                  if(!window.confirm(t("保存时以「{0}」为定位基准合成新联图？原链接和收藏保留，保存前可以撤销。",to.title)))return;
                  dialog.current?.close();merge(link.edge.id,to.id);
                }}>{t("合并为联图")}</UI.Button>}
              {link.kind==="edge"&&link.edge.description&&<UI.Note as="p">{link.edge.description}</UI.Note>}
            </li>)}</ul>
          </details>
        </section>}
        {objects.size>0 && !structure.relations.length && <UI.Note as="p">{t("{0} 个图形或标注", objects.size)}</UI.Note>}
        </>}
      </div>
      <footer><UI.Note>{localFile?t("本地文件不会自动入库。可通过「复制或同步」加入其他空间。"):
        canStar?t("保存时登记卡片与联图。取消空间收藏会保留内容、位置和连线。"):t("保存时登记卡片与联图。")}</UI.Note></footer>
    </dialog>, document.body)}
    {open&&canShare&&space&&sharing&&prepareObjects&&createPortal(<PlacementSharing
      team={space} view={canvasId} target={sharing} access={placementAccess} prepare={()=>prepareObjects(true)}
      cancel={()=>setSharing(undefined)} done={()=>{setSharing(undefined);dialog.current?.close();}}/>, document.body)}
  </>;
}
