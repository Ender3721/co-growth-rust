import { UI } from "../presentation";
import { linkedGraphTree } from "../linked-layout";
import { CardMedia } from "../../CardMedia";
import { LINKED_RELATION_LABEL_LIMIT } from "@co-growth/contracts/graph";
import { RelationLabel, RelationMenu, type RelationLabelActions } from "../../RelationControls";
import { relationMarkers, type RelationAction } from "../../graphRelation";
import { useChildToParentArrows } from "../../graphArrowPreference";
import { shortcutTitle, useShortcutActions } from "../../keyboardShortcuts";
import { ShortcutSettings } from "../../ShortcutSettings";
import { useEffect, useMemo, useRef, useState } from "react";
import { BaseEdge, ControlButton, Controls, getViewportForBounds, Handle, MarkerType, Position, ReactFlow, useInternalNode, type Connection, type ConnectionLineComponentProps, type EdgeProps, type InternalNode, type Node, type NodeProps, type NodeChange, type ReactFlowInstance } from "@xyflow/react";
import { AlertTriangle, Keyboard, Link2, Plus, Trash2, Undo2, Redo2, Unplug, Network, Maximize2, Minimize2, X } from "lucide-react";
import { t, useUiLanguage } from "../../i18n";
import { reverseRagTypeLabel } from "../../fileReverseRag";
import type { LinkedGraphNode, LinkedGraphEdge } from "../linked-data";
import { linkedActions, type LinkedActions } from "../linked-actions";
import { compactLinkedGraphGaps, linkedGraphCurve, linkedGraphViewOffsets, linkedNodeBox, linkedNodeDiameter, linkedReaderWidth, linkedRowGap } from "../linked-layout";
import { findLinkedGraphAttachment, moveLinkedGraphBranch, shouldDetachLinkedGraphDrag } from "./interaction";
import { MarkdownContent } from "../../MarkdownContent";
import { NodeFields, type GraphEditorProps } from "../linked-fields";
export type { GraphEditorProps } from "../linked-fields";
import "@xyflow/react/dist/style.css";

type FlowNode = Node<{ card: LinkedGraphNode; attachmentTarget: boolean; detached: boolean; expanded: boolean; onToggle: () => void }, "linked">;
type Snapshot = { nodes: LinkedGraphNode[]; edges: LinkedGraphEdge[] };
const readingFit = { padding: 0.1, minZoom: 0.85, maxZoom: 1.1 };
const overviewFit = { padding: readingFit.padding, maxZoom: readingFit.maxZoom };
type DragSession = Snapshot & { before: Snapshot; id: string; branchIds: string[]; parents:ReturnType<LinkedActions["topology"]["parents"]>; viewOffsets: ReadonlyMap<string, number> };
function LinkedFlowNode({ data, selected, isConnectable }: NodeProps<FlowNode>) {
  useUiLanguage();
  const node = data.card;
  const contentId = `linked-node-content-${node.id}`;
  return <article data-card-type={node.card_type} style={{width: data.expanded ? linkedReaderWidth : linkedNodeDiameter, height: data.expanded ? undefined : linkedNodeDiameter}}
    className={`linked-flow-card${data.expanded ? " is-expanded" : ""}${selected ? " selected" : ""}${data.attachmentTarget ? " attachment-target" : ""}${data.detached ? " temporarily-detached" : ""}`}>
    <Handle type="target" position={Position.Top} isConnectable={isConnectable} isConnectableStart={false} isConnectableEnd={isConnectable} />
    <div className="linked-flow-card-heading"><strong title={data.expanded ? undefined : node.title}>{node.title}</strong><UI.Button type="button" className="linked-flow-expand nodrag nopan" aria-label={data.expanded ? t("收起节点") : t("展开节点")} title={data.expanded ? t("收起节点") : t("展开节点")} aria-expanded={data.expanded} aria-controls={data.expanded ? contentId : undefined} onClick={event => { event.stopPropagation(); data.onToggle(); }}>{data.expanded ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}</UI.Button></div>
    {data.expanded && <div id={contentId} className="linked-flow-details">
      <UI.Note>{reverseRagTypeLabel(node.card_type)}{node.source_role === "user_assistant" && ` · ${t("问答")}`}{node.card_id && ` · ${t("已收藏")}`}</UI.Note>
      <div className="linked-flow-content nodrag nopan nowheel" tabIndex={0} role="region" aria-label={t("节点正文")}><MarkdownContent content={node.content || node.summary} media={node.media}/><CardMedia media={node.media} content={node.content || node.summary} previewImages/></div>
    </div>}
    {/* Hit the outline from any direction. Text, node dragging and the reader keep the interior. */}
    <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} isConnectableStart={isConnectable} isConnectableEnd={false}>
      <svg width="100%" height="100%" aria-hidden="true">
        <rect width="100%" height="100%" rx={data.expanded ? 12 : "50%"} fill="none" />
      </svg>
    </Handle>
  </article>;
}
const nodeTypes = { linked: LinkedFlowNode };
function flowNodeBox(node: InternalNode<FlowNode>) {
  return linkedNodeBox(node.internals.positionAbsolute, node.data.expanded
    ? {width: node.measured.width || linkedReaderWidth, height: node.measured.height || linkedNodeDiameter} : undefined);
}

function LinkedFlowEdge({ id, source, target, label, style, markerStart, markerEnd, interactionWidth, data }: EdgeProps) {
  const from = useInternalNode<FlowNode>(source), to = useInternalNode<FlowNode>(target);
  if (!from || !to) return null;
  const { path, labelX, labelY } = linkedGraphCurve(flowNodeBox(from), flowNodeBox(to));
  return <><BaseEdge id={id} path={path} style={style} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={interactionWidth}/>
    <RelationLabel id={id} x={labelX} y={labelY} label={String(label ?? "")}
      limit={LINKED_RELATION_LABEL_LIMIT} actions={data?.relation as RelationLabelActions | undefined}/></>;
}

function LinkedConnection({ fromNode, toNode, toX, toY }: ConnectionLineComponentProps<FlowNode>) {
  const end = toNode ? flowNodeBox(toNode) : { x: toX, y: toY, width: 0, height: 0, round: true };
  const { path } = linkedGraphCurve(flowNodeBox(fromNode), end);
  return <path fill="none" stroke="var(--teal)" strokeWidth={2} strokeDasharray="6 4" d={path}/>;
}

const edgeTypes = { relation: LinkedFlowEdge };
const relationDefaults = { type: "relation" };
const relationArrow = { type: MarkerType.ArrowClosed, width: 10, height: 10 };
const sameStructure = (a: Snapshot, b: Snapshot) => JSON.stringify([a.nodes.map(n => [n.id,n.x,n.y]),a.edges]) === JSON.stringify([b.nodes.map(n => [n.id,n.x,n.y]),b.edges]);
const altPressed = (event: MouseEvent | TouchEvent) => "altKey" in event && event.altKey;

export function GraphEditor({ actions = linkedActions, nodes: storedNodes, edges, selected, onSelect, onChange, onError, disabled: locked, reading = false, extraFields, initialView, onViewChange, shortcutRoot, arrange = linkedGraphTree }: GraphEditorProps) {
  useUiLanguage();
  const disabled = reading || locked;
  const editorRef = useRef<HTMLDivElement>(null);
  const shortcutsDialog = useRef<HTMLDialogElement>(null);
  const diagramRef = useRef<HTMLDivElement>(null), flowInstance = useRef<ReactFlowInstance<FlowNode> | null>(null);
  // Opening a sparse graph compacts its display. Geometry edits start from the displayed positions.
  const positioned = useRef<LinkedGraphNode[] | null>(null);
  const nodes = useMemo(() => storedNodes === positioned.current ? storedNodes : compactLinkedGraphGaps(storedNodes), [storedNodes]);
  const live = useRef<Snapshot>({ nodes: storedNodes, edges }); live.current = { nodes: storedNodes, edges };
  const drag = useRef<DragSession | null>(null);
  const fitRequested = useRef(false), revealRequested = useRef("");
  const [history] = useState(actions.createHistory);
  const [, setHistoryVersion] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(initialView?.detailsOpen || false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initialView?.expanded?.filter(id => nodes.some(node => node.id === id))));
  const [expandedHeights, setExpandedHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const viewCallback = useRef(onViewChange); viewCallback.current = onViewChange;
  const readingState = useRef({ selected, detailsOpen, expanded }); readingState.current = { selected, detailsOpen, expanded };
  const initialViewport = useRef(initialView?.viewport);
  function rememberView() {
    const current = readingState.current;
    viewCallback.current?.({ selected: current.selected, detailsOpen: current.detailsOpen, expanded: [...current.expanded],
      viewport: flowInstance.current?.getViewport() || initialViewport.current });
  }
  function fitForReading(actualSize = false) {
    const instance = flowInstance.current, diagram = diagramRef.current;
    if (!instance || !diagram?.clientWidth || !diagram.clientHeight) return;
    const visible = instance.getNodes();
    if (!visible.length) return;
    const focus = instance.getNodesBounds([visible.find(node => node.id === readingState.current.selected) || visible[0]]);
    if (actualSize) {
      void instance.setCenter(focus.x + focus.width / 2, focus.y + focus.height / 2, { zoom: 1 });
      return;
    }
    const width = diagram.clientWidth, height = diagram.clientHeight;
    const view = getViewportForBounds(instance.getNodesBounds(visible), width, height, readingFit.minZoom, readingFit.maxZoom, readingFit.padding);
    // Keep the selected node visible when the entire graph cannot fit at reading size.
    const keepVisible = (offset: number, start: number, size: number, extent: number) =>
      Math.max(16 - start * view.zoom, Math.min(offset, extent - 16 - (start + size) * view.zoom));
    void instance.setViewport({ x: keepVisible(view.x, focus.x, focus.width, width),
      y: keepVisible(view.y, focus.y, focus.height, height), zoom: view.zoom });
  }
  useEffect(() => { rememberView(); }, [selected, detailsOpen, expanded]);
  const viewOffsets = useMemo(() => {
    if (drag.current) return drag.current.viewOffsets;
    const readers = new Map([...expanded].map(id => [id, {width: linkedReaderWidth, height: expandedHeights.get(id) || 320}]));
    return linkedGraphViewOffsets(nodes, readers);
  }, [nodes, expanded, expandedHeights]);
  const viewOffsetsRef = useRef(viewOffsets); viewOffsetsRef.current = viewOffsets;
  const [selectedEdge, setSelectedEdge] = useState(""), [target, setTarget] = useState("");
  const [editingEdgeId, setEditingEdgeId] = useState("");
  const [edgeMenu, setEdgeMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const menuEdge = edgeMenu && edges.find(edge => edge.id === edgeMenu.id);
  const childToParentArrows = useChildToParentArrows();
  const [autoConnect, setAutoConnect] = useState(true), [attachment, setAttachment] = useState(""), [detachPreview, setDetachPreview] = useState(false);
  const selectedNode = nodes.find(node => node.id === selected);
  const components = useMemo(() => actions.topology.components(nodes,edges),[actions,nodes,edges]);
  const detached = useMemo(() => new Set(components.connected ? [] : components.components.slice(1).flat()),[components]);
  const flowNodes = useMemo(() => nodes.map(node => ({id:node.id,type:"linked" as const,position:{x:node.x,y:node.y+(viewOffsets.get(node.id)||0)},selected:node.id===selected,
    initialWidth:expanded.has(node.id)?linkedReaderWidth:linkedNodeDiameter,initialHeight:expanded.has(node.id)?undefined:linkedNodeDiameter,
    data:{card:node,attachmentTarget:node.id===attachment,detached:detached.has(node.id),expanded:expanded.has(node.id),onToggle:()=>{
      if (drag.current) return;
      // A tall article can push the preceding card above the toolbar. Bring
      // that card back into reach on collapse without changing graph positions.
      revealRequested.current=expanded.has(node.id)
        ? [...expanded].filter(id=>id!==node.id).pop() ?? ""
        : node.id;
      setExpanded(before=>{const next=new Set(before);next.has(node.id)?next.delete(node.id):next.add(node.id);return next;});
      onSelect(node.id);setSelectedEdge("");
    }}})),[nodes,selected,attachment,detached,viewOffsets,expanded,onSelect]);
  const previewEdges = attachment && drag.current && !edges.some(edge => edge.source === attachment && edge.target === drag.current!.id)
    ? [{id:"drag-attachment-preview",source:attachment,target:drag.current.id,className:"linked-graph-attachment-preview",selectable:false,
      ...relationMarkers(true, childToParentArrows, relationArrow)}] : [];
  const dragTarget = nodes.find(node => node.id === attachment);
  useEffect(() => {
    const diagram = diagramRef.current; if (!diagram) return;
    let frame = 0, first = true;
    const observer = new ResizeObserver(() => {
      if (first && initialViewport.current) { first = false; return; }
      first = false;
      cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (!drag.current) fitForReading(); });
    });
    observer.observe(diagram);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => { if (disabled) { drag.current=null; setAttachment(""); setDetachPreview(false); setEditingEdgeId(""); setEdgeMenu(null); } },[disabled]);
  useEffect(() => {
    if (!fitRequested.current || drag.current) return;
    fitRequested.current = false;
    const frame = requestAnimationFrame(() => fitForReading());
    return () => cancelAnimationFrame(frame);
  }, [nodes,edges]);
  useEffect(() => {
    const id=revealRequested.current;
    if (!id || !expanded.has(id) || !expandedHeights.has(id)) return;
    const frame=requestAnimationFrame(()=>{
      if (revealRequested.current!==id) return;
      const instance=flowInstance.current,diagram=diagramRef.current;
      const element=diagram?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if (!instance || !diagram || !element?.offsetWidth || !element.offsetHeight) return;
      revealRequested.current="";
      const margin=20,width=diagram.clientWidth,height=diagram.clientHeight,before=instance.getViewport();
      // Read the committed DOM: React Flow may still hold the compact size while
      // its ResizeObserver is delivering the first expanded dimensions.
      const box=element.getBoundingClientRect(),bounds=diagram.getBoundingClientRect();
      const position={x:(box.x-bounds.x-before.x)/before.zoom,y:(box.y-bounds.y-before.y)/before.zoom};
      const zoom=Math.min(Math.max(before.zoom,1),(width-margin*2)/element.offsetWidth,(height-margin*2)/element.offsetHeight);
      let x=width/2-(width/2-before.x)/before.zoom*zoom,y=height/2-(height/2-before.y)/before.zoom*zoom;
      const left=position.x*zoom+x,top=position.y*zoom+y;
      x+=Math.max(0,margin-left)-Math.max(0,left+element.offsetWidth*zoom-(width-margin));
      y+=Math.max(0,margin-top)-Math.max(0,top+element.offsetHeight*zoom-(height-margin));
      // Keep the expanded title and reading area reachable even at the edge of
      // the viewport. Panning/zooming remain presentation state, not graph edits.
      if (x!==before.x || y!==before.y || zoom!==before.zoom) void instance.setViewport({x,y,zoom});
    });
    return ()=>cancelAnimationFrame(frame);
  },[expanded,expandedHeights,viewOffsets]);
  function emit(nextNodes: LinkedGraphNode[], nextEdges: LinkedGraphEdge[], keepPositions = true) {
    positioned.current = keepPositions ? nextNodes : null;
    live.current={nodes:nextNodes,edges:nextEdges}; onChange(nextNodes,nextEdges);
  }
  function applyStructure(nextNodes: LinkedGraphNode[], nextEdges: LinkedGraphEdge[], before=live.current, tree = JSON.stringify([before.nodes.map(node=>node.id),before.edges]) !== JSON.stringify([nextNodes.map(node=>node.id),nextEdges])) {
    if (tree && arrange) { nextNodes=arrange(nextNodes,nextEdges); fitRequested.current=true; }
    const next={nodes:nextNodes,edges:nextEdges};
    if (sameStructure(before,next) && sameStructure(live.current,next)) { fitRequested.current=false; if (tree && arrange) fitForReading(); return; }
    if (!sameStructure(before,next)) {
      history.remember(before); setHistoryVersion(value=>value+1);
    }
    emit(nextNodes,nextEdges, nextNodes !== storedNodes || positioned.current === storedNodes);
  }
  function updateRelation(id: string, edit: RelationAction | { label: string }) {
    if (disabled || drag.current) return;
    const before = live.current, edge = before.edges.find(item => item.id === id);
    if (!edge || (typeof edit !== "string" && edit.label === (edge.label || ""))) return;
    const result = actions.edit(before,{type:"relation",edge:id,action:edit});
    applyStructure(before.nodes,result.edges,before,false);
  }
  function startRelationLabel(id: string) {
    if (disabled || drag.current) return;
    setSelectedEdge(id); setEditingEdgeId(id); setEdgeMenu(null);
  }
  function finishRelationLabel(id: string, label?: string) {
    if (label !== undefined) updateRelation(id, { label });
    setEditingEdgeId("");
  }
  const flowEdges = edges.map(edge => ({
    ...edge, ...relationMarkers(edge.directed, childToParentArrows, relationArrow), selected: edge.id === selectedEdge,
    data: { relation: disabled ? undefined : { editing: editingEdgeId === edge.id, start: startRelationLabel, finish: finishRelationLabel } }
  }));
  function replay(action:"undo"|"redo") {
    if (disabled || drag.current) return;
    const snapshot=history[action](live.current);
    if (!snapshot) return;
    emit(snapshot.nodes,snapshot.edges,false);
    onSelect(snapshot.nodes.some(node=>node.id===selected)?selected:snapshot.nodes[0]?.id||"");
    setSelectedEdge("");
    setHistoryVersion(value=>value+1);
  }
  const undo=()=>replay("undo"), redo=()=>replay("redo");
  function updateNode(patch: Partial<LinkedGraphNode>) {
    if (disabled) return;
    const next=actions.edit({nodes:storedNodes,edges},{type:"update",node:selected,patch});
    emit(next.nodes,edges,positioned.current===storedNodes);
  }
  function structure(command:Parameters<LinkedActions["edit"]>[1]) {
    if (disabled || drag.current) return;
    const result=actions.edit({nodes,edges},command);
    if (result.reason==="duplicate") onError(t("这两个节点已经相连。"));
    if (result.reason || (result.nodes===nodes && result.edges===edges)) return;
    applyStructure(result.nodes,result.edges);
    if (result.selection) {onSelect(result.selection);setTarget("");}
    setSelectedEdge("");
  }
  function connect({source,target}: Connection | {source:string;target:string}) {
    if (source && target) structure({type:"connect",source,target});
  }
  function removeEdge() { structure({type:"disconnect",edge:selectedEdge}); }
  function disconnectParent() { structure({type:"reparent",node:selected,parent:null}); }
  function removeNode() { structure({type:"removeNode",node:selected}); }
  function addChild() {
    structure({type:"child",parent:selected,title:t("新卡片"),content:t("在这里写入内容")});
  }
  function geometry(nextNodes: LinkedGraphNode[]) {
    return nextNodes.map(node => ({id: node.id, ...linkedNodeBox({x: node.x, y: node.y + (viewOffsetsRef.current.get(node.id) || 0)},
      expanded.has(node.id) ? {width: linkedReaderWidth, height: expandedHeights.get(node.id) || 320} : undefined)}));
  }
  function moveDrag(node:FlowNode) {
    const session=drag.current; if (!session) return live.current.nodes;
    const start=session.nodes.find(item=>item.id===session.id)!;
    return moveLinkedGraphBranch(session.nodes,session.branchIds,{x:node.position.x-start.x,y:node.position.y-(start.y+(session.viewOffsets.get(node.id)||0))});
  }
  function dragStart(_event:MouseEvent|TouchEvent,node:FlowNode) {
    if (disabled) return;
    const current=live.current;
    drag.current={nodes,edges,before:current,id:node.id,branchIds:actions.topology.branch(nodes,edges,node.id),parents:actions.topology.parents(nodes,edges,node.id),viewOffsets:new Map(viewOffsetsRef.current)};
    onSelect(node.id); setSelectedEdge(""); setAttachment(""); setDetachPreview(false);
  }
  function attachmentAt(next: LinkedGraphNode[], session: DragSession, zoom: number) {
    // Leave room for small free drags between neighboring rows.
    return findLinkedGraphAttachment(geometry(next),session.edges,session.id,{zoom,parents:session.parents,thresholdPx: Math.min(64, linkedRowGap * 0.7 * zoom)});
  }
  function previewDrag(event:MouseEvent|TouchEvent,node:FlowNode) {
    const session=drag.current; if (!session || disabled) return;
    const next=moveDrag(node), zoom=flowInstance.current?.getZoom()||1;
    const automatic=next!==session.nodes && autoConnect && !altPressed(event);
    const candidate=automatic?attachmentAt(next,session,zoom):null;
    setAttachment(candidate?.id||"");
    setDetachPreview(automatic&&!candidate&&shouldDetachLinkedGraphDrag(geometry(session.nodes),geometry(next),session.edges,node.id,{zoom,parents:session.parents}));
    if (next!==session.nodes || live.current.nodes!==session.before.nodes) emit(next,session.edges);
  }
  function dragStop(event:MouseEvent|TouchEvent,node:FlowNode) {
    const session=drag.current; if (!session || disabled) return;
    let next=moveDrag(node); const zoom=flowInstance.current?.getZoom()||1;
    const automatic=next!==session.nodes && autoConnect && !altPressed(event);
    const candidate=automatic?attachmentAt(next,session,zoom):null;
    let nextEdges=session.edges;
    if (candidate) {
      const result=actions.topology.reparent(next,nextEdges,node.id,candidate.id);
      nextEdges=result.edges;
    } else if (automatic&&shouldDetachLinkedGraphDrag(geometry(session.nodes),geometry(next),nextEdges,node.id,{zoom,parents:session.parents})) {
      nextEdges=actions.topology.reparent(next,nextEdges,node.id,null).edges;
    }
    drag.current=null; setAttachment(""); setDetachPreview(false);
    if (next!==session.nodes || live.current.nodes!==session.before.nodes) applyStructure(next,nextEdges,session.before,nextEdges !== session.edges);
  }
  const shortcuts = useShortcutActions(shortcutRoot ?? editorRef, {
    "linked.undo": !disabled ? undo : undefined,
    "linked.redo": !disabled ? redo : undefined,
    "linked.delete": !disabled ? () => {
      if (drag.current) return;
      if (selectedEdge) removeEdge();
      else removeNode();
    } : undefined,
    "linked.child": !disabled && !drag.current ? addChild : undefined,
    "linked.arrange": arrange && !disabled && !drag.current ? () => applyStructure(nodes, edges, live.current, true) : undefined,
    "linked.details": () => setDetailsOpen(value => !value),
    "linked.fit": () => { if (!drag.current) void flowInstance.current?.fitView(overviewFit); },
  });
  return <div ref={editorRef} className={`linked-graph-editor${detailsOpen ? " has-details" : ""}`}>
    {shortcutRoot && <dialog ref={shortcutsDialog} className="linked-graph-dialog" aria-label={t("操作与快捷键")}>
      <header><UI.Heading>{t("操作与快捷键")}</UI.Heading><UI.Button type="button" className="icon-button" aria-label={t("关闭快捷键设置")} onClick={() => shortcutsDialog.current?.close()}><X size={18}/></UI.Button></header>
      <ShortcutSettings initialScope="linked"/>
    </dialog>}
    {!disabled && edgeMenu && menuEdge && <RelationMenu x={edgeMenu.x} y={edgeMenu.y} directed={menuEdge.directed} onClose={() => setEdgeMenu(null)}
      onAction={action => { updateRelation(menuEdge.id, action); setEdgeMenu(null); }}/>}
    {!components.connected&&<div className="linked-graph-connectivity-warning" role="alert"><AlertTriangle size={18}/><div><strong>{t("暂时断开：当前有 {0} 个分支",components.components.length)}</strong><p>{t("可以继续调整；重新连接后才能保存、收藏或导入。")}</p></div></div>}
    <section className="linked-graph-diagram-panel" aria-label={t("图结构调整")}>
      <div className="linked-graph-structure-heading"><UI.Note as="span">{components.connected?t("{0} 个节点 · 连通",nodes.length):t("{0} 个节点 · {1} 个分支",nodes.length,components.components.length)}</UI.Note><UI.Button className="secondary-button inline" title={shortcutTitle(t("节点详情"), "linked.details", shortcuts)} aria-expanded={detailsOpen} aria-controls="linked-node-details" onClick={() => setDetailsOpen(value => !value)}>{t("节点详情")}</UI.Button></div>
      {!reading && <div className="linked-graph-structure-toolbar" role="toolbar" aria-label={t("图结构调整")}>
        <div role="group" aria-label={t("节点操作")}><UI.Button className="secondary-button inline" disabled={disabled||!selectedNode||nodes.length>=100||edges.length>=200} title={shortcutTitle(t("延伸节点"), "linked.child", shortcuts)} onClick={addChild}><Plus size={15}/>{t("延伸节点")}</UI.Button><UI.Button className="icon-button" aria-label={t("删除节点")} title={shortcutTitle(t("删除节点"), "linked.delete", shortcuts)} disabled={disabled||!selectedNode||nodes.length<=1} onClick={removeNode}><Trash2 size={15}/></UI.Button><UI.Button className="icon-button" aria-label={t("断开上级连接")} title={t("断开上级连接")} disabled={disabled||!selectedNode||!edges.some(edge=>edge.directed!==false && edge.target===selected)} onClick={disconnectParent}><Unplug size={15}/></UI.Button></div>
        <details className="linked-graph-connection-menu"><summary>{t("连线操作")}</summary><div role="group" aria-label={t("连线操作")}><select aria-label={t("连接到节点")} value={nodes.some(node=>node.id===target&&node.id!==selected)?target:""} disabled={disabled||!selectedNode} onChange={event=>setTarget(event.target.value)}><option value="">{t("连接到节点")}</option>{nodes.filter(node=>node.id!==selected).map(node=><option key={node.id} value={node.id}>{node.title}</option>)}</select><UI.Button className="secondary-button inline" disabled={disabled||!nodes.some(node=>node.id===target&&node.id!==selected)||!selectedNode||edges.length>=200} onClick={()=>{connect({source:selected,target});setTarget("");}}><Link2 size={15}/>{t("连接")}</UI.Button><UI.Button className="text-button" disabled={disabled||!edges.some(edge=>edge.id===selectedEdge)} onClick={removeEdge}><Trash2 size={15}/>{t("删除选中连线")}</UI.Button></div></details>
        <div className="linked-graph-history-tools" role="group" aria-label={t("结构历史")}><UI.Button className="secondary-button inline" disabled={disabled||!!drag.current||!arrange} title={shortcutTitle(t("自动布局"), "linked.arrange", shortcuts)} onClick={()=>applyStructure(nodes,edges,live.current,true)}><Network size={15}/>{t("自动布局")}</UI.Button><UI.Button className="icon-button" aria-label={t("撤销结构调整")} title={shortcutTitle(t("撤销结构调整"), "linked.undo", shortcuts)} disabled={disabled||!history.canUndo} onClick={undo}><Undo2 size={16}/></UI.Button><UI.Button className="icon-button" aria-label={t("重做结构调整")} title={shortcutTitle(t("重做结构调整"), "linked.redo", shortcuts)} disabled={disabled||!history.canRedo} onClick={redo}><Redo2 size={16}/></UI.Button><label><input type="checkbox" checked={autoConnect} disabled={disabled} onChange={event=>setAutoConnect(event.target.checked)}/>{t("拖动自动连接")}</label></div>
        {shortcutRoot && <UI.Button type="button" className="secondary-button inline" aria-haspopup="dialog" onClick={() => shortcutsDialog.current?.showModal()}><Keyboard size={16}/>{t("操作与快捷键")}</UI.Button>}
      </div>}
      {(attachment || detachPreview) && <UI.Note as="div" className="linked-graph-diagram-help has-drag-preview" role="status">{dragTarget ? t("松开，连接到“{0}”", dragTarget.title) : t("松开，暂时断开上级连接")}</UI.Note>}
      <div ref={diagramRef} className="linked-graph-diagram" data-testid="linked-graph-diagram"><ReactFlow<FlowNode> onInit={instance=>{flowInstance.current=instance;if (!initialViewport.current) fitForReading();rememberView();}} onMoveEnd={rememberView} defaultViewport={initialViewport.current} nodes={flowNodes} edges={[...flowEdges,...previewEdges]} nodeTypes={nodeTypes} edgeTypes={edgeTypes} defaultEdgeOptions={relationDefaults} defaultMarkerColor="var(--teal)" minZoom={0.12} maxZoom={2} nodeDragThreshold={0} nodesDraggable={!disabled} nodesConnectable={!disabled} connectionLineComponent={LinkedConnection} isValidConnection={edge => edge.source !== edge.target} deleteKeyCode={null} onNodeClick={(_,node)=>{onSelect(node.id);setSelectedEdge("");if(reading)setDetailsOpen(true);}} onEdgeClick={(_,edge)=>{if(edge.id!=="drag-attachment-preview")setSelectedEdge(edge.id);}}
        onEdgeContextMenu={disabled ? undefined : (event, edge) => {
          if (drag.current) return;
          event.preventDefault(); event.stopPropagation(); setSelectedEdge(edge.id);
          setEdgeMenu({ id: edge.id, x: event.clientX, y: event.clientY });
        }} onEdgeDoubleClick={(_, edge) => startRelationLabel(edge.id)} onConnect={connect} onNodeDragStart={dragStart} onNodeDrag={previewDrag} onNodeDragStop={dragStop} onNodesChange={(changes:NodeChange<FlowNode>[])=>{
        const dimensions=changes.filter(change=>change.type==="dimensions"&&change.dimensions&&expanded.has(change.id));
        if(dimensions.length) setExpandedHeights(before=>{
          const next=new Map(before);let changed=false;
          for(const change of dimensions) if(change.type==="dimensions"&&change.dimensions&&next.get(change.id)!==change.dimensions.height){next.set(change.id,change.dimensions.height);changed=true;}
          return changed?next:before;
        });
        if(disabled||drag.current)return;
        const positions=changes.filter(change=>change.type==="position"&&change.position);
        if(positions.length)emit(nodes.map(node=>{const change=positions.find(item=>item.type==="position"&&item.id===node.id);return change?.type==="position"&&change.position?{...node,x:change.position.x,y:change.position.y-(viewOffsetsRef.current.get(node.id)||0)}:node;}),edges);
      }} onPaneClick={()=>setSelectedEdge("")}><Controls showInteractive={false} fitViewOptions={overviewFit}>
        <ControlButton className="linked-graph-actual-size" aria-label={t("以原始大小查看所选节点")} title={t("以原始大小查看所选节点")} onClick={()=>fitForReading(true)}>1:1</ControlButton>
      </Controls></ReactFlow></div>
    </section>
    {detailsOpen && <aside id="linked-node-details" className="linked-graph-node-editor" aria-label={t("节点分类与详情")}><div className="linked-graph-details-heading"><UI.Heading>{t("节点详情")}</UI.Heading><UI.Button className="icon-button" aria-label={t("收起节点详情")} onClick={() => setDetailsOpen(false)}>×</UI.Button></div><select aria-label={t("选择联图节点")} value={selectedNode?.id||""} onChange={event=>{onSelect(event.target.value);setSelectedEdge("");}}>{nodes.map((node,index)=><option key={node.id} value={node.id}>{index+1}. {node.title}</option>)}</select>
      {selectedNode && (reading ? <article key={selectedNode.id}>
        <h3>{selectedNode.title}</h3>
        <MarkdownContent content={selectedNode.content||selectedNode.summary} media={selectedNode.media}/>
        <CardMedia content={selectedNode.content||selectedNode.summary} media={selectedNode.media} previewImages/>
        {extraFields}
      </article> : <>{extraFields}<NodeFields node={selectedNode} disabled={disabled} updateNode={updateNode}/></>)}
    </aside>}
  </div>;
}
