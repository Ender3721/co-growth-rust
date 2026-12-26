import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Crosshair, Layers3, Network, X } from "lucide-react";
import type { CanvasHierarchy, CanvasLinkedGraph } from "../graph-structure";
import { CopyReference, describeObjects, objectLabel, openReference } from "../object-relations";
import { UI } from "../presentation";
import { t, useUiLanguage } from "../../i18n";
import type { CanvasNode } from "../../types";
import "./canvasStructure.css";

type Props = {
  canvasId: string;
  teamId?: string;
  privateView: boolean;
  structure: CanvasHierarchy;
  collected: ReadonlyMap<string, string>;
  title: string;
  groupTitle: (graph: CanvasLinkedGraph) => string;
  locate: (ids: string[]) => void;
};

export function CanvasStructure({ canvasId, teamId, privateView, structure, collected, title, groupTitle, locate }: Props) {
  useUiLanguage();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal(); }, [open]);
  const { cards, graphs, standalone, objects } = structure;
  const index = useMemo(()=>open ? describeObjects(
    {kind:"canvas",id:canvasId,teamId},
    [...cards.values()].map(n=>({node:n.id,source:n.cardId,collection:n.collectionCardId,
      personal:collected.get(n.id),content:n.content,summary:n.subtitle})),
    graphs.map(graph=>[...graph.nodeIds]),location.href
  ) : null,[open,cards,graphs,canvasId,teamId,collected]);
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
    const saved = index?.saved.has(node.id);
    return <li key={node.id}><UI.Button type="button" className="outline-node" onClick={() => show([node.id])}>
      <i data-collected={saved}/><span>{name(node)}</span>
      <UI.Note>{saved ? t("已收藏") : t("仅在画布")}</UI.Note><Crosshair size={15}/>
    </UI.Button></li>;
  };
  return <>
    <UI.Button type="button" className="canvas-outline-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Layers3 size={16}/>{t("画布结构")}
    </UI.Button>
    {index && createPortal(<dialog className="canvas-outline" aria-labelledby="canvas-outline-title"
      ref={dialog}
      onClose={() => setOpen(false)} onKeyDown={event => event.stopPropagation()}>
      <header>
        <div><UI.Note>{t("画布 · 整图")}</UI.Note><UI.Heading id="canvas-outline-title">{title}</UI.Heading></div>
        <UI.Button type="button" className="icon-button" aria-label={t("关闭")} onClick={() => dialog.current?.close()}><X size={18}/></UI.Button>
      </header>
      <div className="outline-summary">
        <UI.Body>{t("{0} 个联图", graphs.length)}</UI.Body>
        <UI.Body>{t("{0} 张卡片", cards.size)}</UI.Body>
        <UI.Note>{t("已收藏 {0} 张", index.projection.collected)}</UI.Note>
        {privateView && <CopyReference owner={index.projection.owner} title={title}/>}
      </div>
      <div className="outline-content">
        {graphs.map(graph => <section key={graph.representative.id}>
          <details>
            <summary><ChevronRight size={16}/><Network size={17}/><strong>{groupTitle(graph)}</strong>
              <UI.Note>{t("{0} 张卡片", graph.cardCount)} · {t("{0} 条连线", graph.edges.length)}</UI.Note>
            </summary>
            <ul>{graph.cards.map(row)}</ul>
            <UI.Button type="button" className="outline-locate" onClick={() => show(graph.cards.map(node => node.id))}>
              <Crosshair size={16}/>{t("定位整个联图")}
            </UI.Button>
            <ul className="outline-relations">{graph.edges.map(edge => <li key={edge.id}>
              <UI.Note as="span">{name(cards.get(edge.source)!)} {edge.directed === false ? "—" : "→"} {name(cards.get(edge.target)!)}</UI.Note>
              {edge.label && <UI.Note>{edge.label}</UI.Note>}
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
            </li>)}</ul>
          </details>
        </section>}
        {objects.size>0 && !structure.relations.length && <UI.Note as="p">{t("{0} 个图形或标注", objects.size)}</UI.Note>}
      </div>
      <footer><UI.Note>{t("有连线的卡片组成联图。收藏只影响卡片是否进入卡片库。")}</UI.Note></footer>
    </dialog>, document.body)}
  </>;
}
