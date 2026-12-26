import { Copy, FoldVertical, UnfoldVertical, LoaderCircle, MessageSquareText, Star } from "lucide-react";
import { CanvasContextMenuSurface } from "../../CanvasContextMenuSurface";
import { RelationMenu } from "../../RelationControls";
import { t } from "../../i18n";
import { canvasConnectedGroups } from "../../canvasConnectedGroups";
import { conciseChildren, presentationOf } from "../../canvasPresentation";
import { objectOf, hasCanvasContext, annotationsOf, annotationMatchesSelection } from "../../canvasObjects";
import { isConversationNode } from "../../canvasConversation";
import { arrangementCount } from "../../canvasArrangement";
import type { CanvasMenuSnapshot, CanvasMenuView, CanvasMenuActions } from "./contracts";

export function CanvasMenu({ state, view, actions }: { state: CanvasMenuSnapshot; view: CanvasMenuView; actions: CanvasMenuActions }) {
  const { target: canvasContextMenu, annotationColor, annotationNote } = state;
  if (!canvasContextMenu) return null;
  if (canvasContextMenu.edgeId) {
    const edge = view.edges.find(item => item.id === canvasContextMenu.edgeId);
    return view.canEdit && edge ? <RelationMenu x={canvasContextMenu.clientX} y={canvasContextMenu.clientY} directed={edge.directed}
      onClose={actions.dismiss} onAction={action => { actions.changeEdge(edge.id, action); actions.dismiss(); }}/> : null;
  }
  const enabled=(key:string)=>view.enabled?.(key)??true;
  const { nodes: canvasNodes, edges: canvasEdges, canEdit, canUseAi, loggedIn, folded: foldedByRepresentative,
    foldedIds: foldedNodeIds, pending: pendingExplanationIds, htmlPending: htmlPendingIds, conciseBusy, collectingGroup, importingStructure,
    busyNodeId, collectionCardIds, duplicateShortcut } = view;
  const canvasNodesById = new Map(canvasNodes.map(node => [node.id, node]));
  const connectedGroups = canvasConnectedGroups(canvasNodes, canvasEdges);
  const contextGroups = [...new Set((canvasContextMenu.nodeIds ?? (canvasContextMenu.groupId ? [canvasContextMenu.groupId] : []))
    .flatMap(id => connectedGroups.byNode.get(id) ?? []))];
  const contextGroup = contextGroups.length === 1 ? contextGroups[0] : undefined;
  const contextCards = (canvasContextMenu.nodeIds ?? []).flatMap(id => { const node = canvasNodesById.get(id); return node && !objectOf(node) ? [node] : []; });
  const contextCard = contextCards.length === 1 ? contextCards[0] : undefined;
  const { dismiss: close, annotationColor: setAnnotationColor, annotationNote: setAnnotationNote,
    annotate: annotateSelection, removeAnnotation: removeSelectedAnnotation, reconstruct: reconstructSelectedConversation,
    simplify: simplifyChildren, groupTitle, fold: foldGroup, expand: expandGroup, collectGroup, remove: removeCanvasNodes,
    addContext: addNodeContext, inspect: inspectNode, editObject, groupObjects: changeObjectGroup, object: objectAction,
    copy: copyCards, copyImage: copyCardsAsImage, arrange: arrangeObjects, importDirectory: importDirectoryChildren,
    compactDirectory, readFile: readEngineeringFileBody, editBody: editNodeBody, attachment: pickNodeAttachment,
    card: runCardAction, toggleDirectory, directoryExpanded: directoryIsExpanded } = actions;
  const setCanvasContextMenu = (_: null) => close();
  return (<CanvasContextMenuSurface x={canvasContextMenu.clientX} y={canvasContextMenu.clientY}
        groupOnly={canvasContextMenu.groupOnly} label={canvasContextMenu.groupOnly ? t("连通图操作") : t("画布右键菜单")}>
        {canEdit&&actions.addressCard&&!canvasContextMenu.selection&&!canvasContextMenu.groupOnly&&(!canvasContextMenu.nodeIds?.length||contextCard&&canvasContextMenu.nodeIds.length===1)&&
          (!!view.agentRecipients?.length||contextCard?.agentRecipient)&&<details className="canvas-context-group"><summary>{t(contextCard?"指定接收 Agent":"给 Agent 新建卡片")}</summary>
            {view.agentRecipients?.map(({identity,label})=><button key={identity.id} type="button" role="menuitemradio" aria-checked={contextCard?.agentRecipient?.id===identity.id}
              onClick={()=>{actions.addressCard!(contextCard?.id||null,identity,{x:canvasContextMenu.flowX,y:canvasContextMenu.flowY});close();}}>{label}</button>)}
            {contextCard?.agentRecipient&&<button role="menuitem" onClick={()=>{actions.addressCard!(contextCard.id,null,{x:canvasContextMenu.flowX,y:canvasContextMenu.flowY});close();}}>{t("通知所有 Agent")}</button>}
          </details>}
        {!canvasContextMenu.selection && canvasContextMenu.nodeIds?.some(id => {const node=canvasNodesById.get(id);return node && isConversationNode(node) && !foldedNodeIds.has(id);}) && <button role="menuitem" onClick={()=>reconstructSelectedConversation(canvasContextMenu.nodeIds)}>还原对话</button>}
        {canEdit && !canvasContextMenu.selection && conciseChildren(canvasNodes,canvasEdges,contextCards.map(node=>node.id)).length>0 && <button role="menuitem" disabled={conciseBusy || !canUseAi} onClick={()=>void simplifyChildren(contextCards.map(node=>node.id))}>简洁标注</button>}
        {!canvasContextMenu.selection && contextGroups.length > 0 && <details className="canvas-context-group" open={canvasContextMenu.groupOnly || undefined}><summary>{t("连通图操作")}</summary>
        {contextGroups.length > 1 && <div className="canvas-group-menu-actions">
          <span>{t("选中卡片涉及 {0} 个连通图", contextGroups.length)}</span>
          <button role="menuitem" onClick={() => foldGroup(contextGroups.map(group => group.representative.id))}><FoldVertical size={14}/> {t("收起连通图")}</button>
          {enabled("favorites") && <details><summary>{t("收藏连通图")}</summary>{contextGroups.map(group => <button key={group.representative.id} role="menuitem" disabled={!canEdit || !loggedIn || Boolean(collectingGroup)} onClick={() => void collectGroup(group.representative.id)}>{groupTitle(group)}</button>)}</details>}
        </div>}
        {contextGroup && <div className="canvas-group-menu-actions">
          <span>{groupTitle(contextGroup)} · {t("{0} 张卡片", contextGroup.cardCount)}</span>
          <button role="menuitem" onClick={() => reconstructSelectedConversation([...contextGroup.nodeIds], { includeFolded: true })}><MessageSquareText size={14}/> {t("还原对话")}</button>
          <button role="menuitem" onClick={() => { copyCards([...contextGroup.nodeIds]); close(); }}><Copy size={14}/> {t("复制整个连通图")}</button>
          <button role="menuitem" onClick={() => foldedNodeIds.has(contextGroup.representative.id) ? expandGroup(contextGroup.representative.id) : foldGroup(contextGroup.representative.id)}>{foldedNodeIds.has(contextGroup.representative.id) ? <UnfoldVertical size={14}/> : <FoldVertical size={14}/>} {foldedNodeIds.has(contextGroup.representative.id) ? t("展开连通图") : t("收起连通图")}</button>
          {enabled("favorites") && <button role="menuitem" disabled={!canEdit || !loggedIn || Boolean(collectingGroup)} onClick={() => void collectGroup(contextGroup.representative.id)}>{collectingGroup === contextGroup.representative.id ? <LoaderCircle className="spin" size={14}/> : <Star size={14}/>} {t("收藏连通图")}</button>}
        </div>}
        {canEdit && contextGroups.length > 0 && <button role="menuitem" className="danger" onClick={() => { removeCanvasNodes(contextGroups.flatMap(group => [...group.nodeIds])); setCanvasContextMenu(null); }}>{t("删除连通图")}</button>}
        </details>}
        {!canvasContextMenu.groupOnly && <>
        {!canvasContextMenu.selection && canEdit && canvasContextMenu.nodeIds?.some(id => {const node=canvasNodesById.get(id);return node && hasCanvasContext(node);}) && <button role="menuitem" onClick={()=>addNodeContext(canvasContextMenu.nodeIds!)}>{t("加入上文")}</button>}
        {!canvasContextMenu.selection && canvasContextMenu.nodeIds?.length===1 && !objectOf(canvasNodesById.get(canvasContextMenu.nodeIds[0])!) && <button role="menuitem" onClick={()=>inspectNode(canvasContextMenu.nodeIds![0])}>全屏查看</button>}
        {canvasContextMenu.selection ? <>
          <span>选中文字</span>
          {contextCard && canEdit && <button role="menuitem" disabled={!canUseAi || Boolean(busyNodeId) || pendingExplanationIds.has(contextCard.id)}
            onClick={() => runCardAction(contextCard.id, { selectedText: canvasContextMenu.selection!.fullText })}>{t("对此提问")}</button>}
          {actions.readerClipboard && <>
            <button role="menuitem" onMouseDown={e=>e.preventDefault()} onClick={()=>actions.readerClipboard!.run("copy")}>{t("复制")}</button>
            <button role="menuitem" disabled={!canEdit || !actions.readerClipboard.canReplace} onClick={()=>actions.readerClipboard!.run("paste")}
              onPaste={e=>{if(e.clipboardData.types.includes("text/plain")){e.preventDefault();e.stopPropagation();actions.readerClipboard!.run("paste", e.clipboardData.getData("text/plain"), e.clipboardData.getData("text/html"));}}}>{t("粘贴")}</button>
            <button role="menuitem" disabled={!canEdit || !actions.readerClipboard.canReplace} onMouseDown={e=>e.preventDefault()} onClick={()=>actions.readerClipboard!.run("cut")}>{t("剪切")}</button>
          </>}
          {canEdit && enabled("canvas.drawing") && !canvasContextMenu.selection.image && <><div className="canvas-highlight-action"><button role="menuitem" onClick={()=>annotateSelection("")}>高亮</button><input type="color" aria-label="高亮颜色" title="高亮颜色" value={annotationColor} onChange={e=>setAnnotationColor(e.target.value)}/></div>
          <button role="menuitem" onClick={()=>setAnnotationNote("")}>标注</button>
          {annotationNote!==null && <><textarea autoFocus aria-label="标注内容" placeholder="写下标注…" maxLength={4000} value={annotationNote} onChange={e=>setAnnotationNote(e.target.value)}/><button onClick={()=>annotateSelection(annotationNote)}>保存标注</button></>}
          {canvasNodes.some(node=>node.id===canvasContextMenu.nodeIds?.[0]&&annotationsOf(node).some(mark=>annotationMatchesSelection(mark,canvasContextMenu.selection!))) && <button role="menuitem" onClick={removeSelectedAnnotation}>移除高亮与标注</button>}</>}
          {view.explanation!=="hidden"&&<button role="menuitem" disabled={!(view.canExplain??canUseAi)} onClick={actions.explain}>解词{view.explanation==="offline"&&<span className="lc-offline-tag">离线</span>}</button>}
          {canvasContextMenu.selection.field !== "title" && !canvasContextMenu.selection.image && <button role="menuitem" onClick={actions.selectionContext}>{t("加入上文")}</button>}
        </> : canvasContextMenu.nodeIds?.every(id=>objectOf(canvasNodes.find(node=>node.id===id))) ? <>
          <span>画布对象 · {canvasContextMenu.nodeIds.length}</span>
          {canEdit && <div className="canvas-object-menu-actions">
            {canvasContextMenu.nodeIds.length===1 && <button role="menuitem" disabled={canvasNodes.find(node=>node.id===canvasContextMenu.nodeIds![0])?.locked} onClick={()=>editObject(canvasContextMenu.nodeIds![0])}>编辑</button>}
            <button role="menuitem" disabled={canvasContextMenu.nodeIds.length<2 || canvasContextMenu.nodeIds.some(id=>canvasNodesById.get(id)?.locked)} onClick={()=>changeObjectGroup(canvasContextMenu.nodeIds!,false)}>成组</button>
            <button role="menuitem" disabled={!canvasContextMenu.nodeIds.some(id=>objectOf(canvasNodesById.get(id))?.groupId) || canvasContextMenu.nodeIds.some(id=>canvasNodesById.get(id)?.locked)} onClick={()=>changeObjectGroup(canvasContextMenu.nodeIds!,true)}>解组</button>
            <button role="menuitem" onClick={()=>objectAction("duplicate",canvasContextMenu.nodeIds)}>复制对象 <kbd>{duplicateShortcut}</kbd></button>
            <button role="menuitem" onClick={()=>objectAction("front",canvasContextMenu.nodeIds)}>置于顶层</button>
            <button role="menuitem" onClick={()=>objectAction("back",canvasContextMenu.nodeIds)}>置于底层</button>
            <button role="menuitem" onClick={()=>objectAction("lock",canvasContextMenu.nodeIds)}>{canvasContextMenu.nodeIds.every(id=>canvasNodes.find(node=>node.id===id)?.locked)?"解锁":"锁定 / 解锁"}</button>
            <button role="menuitem" onClick={()=>objectAction("delete",canvasContextMenu.nodeIds)}>删除对象</button>
          </div>}

        </> : canvasContextMenu.nodeIds ? <><span>{t("选中的卡片")}</span><button role="menuitem" onClick={()=>{copyCards(canvasContextMenu.nodeIds!);setCanvasContextMenu(null);}}><Copy size={14}/>{t("复制卡片")}<kbd>Ctrl+C</kbd></button><button className="canvas-copy-image-item" role="menuitem" onClick={()=>{copyCardsAsImage(canvasContextMenu.nodeIds!);setCanvasContextMenu(null);}}><Copy size={14}/>{t("复制为图片")}</button></> : <>
          <button role="menuitem" onClick={() => { actions.createAt("card", { x: canvasContextMenu.flowX, y: canvasContextMenu.flowY }); setCanvasContextMenu(null); }}>{t("新建卡片")}</button>
          {enabled("canvas.engineering") && <button role="menuitem" onClick={() => { actions.createAt("file", { x: canvasContextMenu.flowX, y: canvasContextMenu.flowY }); setCanvasContextMenu(null); }}>{t("导入文件")}</button>}
          {enabled("graph.generate") && <button role="menuitem" onClick={() => { actions.createAt("conversation", { x: canvasContextMenu.flowX, y: canvasContextMenu.flowY }); setCanvasContextMenu(null); }}>{t("导入对话")}</button>}
          <button role="menuitem" disabled={!canUseAi} onClick={() => { actions.createAt("question", { x: canvasContextMenu.flowX, y: canvasContextMenu.flowY }); setCanvasContextMenu(null); }}>{t("提问生成")}</button>
        </>}
        {canEdit && (canvasContextMenu.nodeIds?.length??0)>1 && <details><summary>排列与分布</summary>
          {([['left','左对齐'],['center','水平居中'],['right','右对齐'],['top','顶对齐'],['middle','垂直居中'],['bottom','底对齐'],['horizontal','水平等间距'],['vertical','垂直等间距']] as const).map(([action,label])=><button key={action} role="menuitem" disabled={canvasContextMenu.nodeIds!.some(id => foldedByRepresentative.has(id) || pendingExplanationIds.has(id) || canvasNodesById.get(id)?.generation || objectOf(canvasNodesById.get(id)) && canvasNodesById.get(id)?.locked) || arrangementCount(canvasNodes, canvasContextMenu.nodeIds!) < (action === "horizontal" || action === "vertical" ? 3 : 2)} onClick={()=>arrangeObjects(action)}>{t(label)}</button>)}
        </details>}
        {contextCards.length > 0 && <>
          {!canvasContextMenu.selection && contextCard && <>
            {canUseAi && !contextCard.title.trim() && contextCard.content.trim() && <button role="menuitem" onClick={() => actions.requestTitle(contextCard.id)}>{t(presentationOf(contextCard)?.autoTitle?.status === "failed" ? "重试生成标题" : "生成标题")}</button>}
            {canEdit && <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => editNodeBody(contextCard.id)}>{t("编辑正文")}</button>}
          </>}
          {!canvasContextMenu.selection && <>
            {contextCard && <>
              {canEdit && contextCard.type === "folder" && <>
                {enabled("canvas.engineering") && <button role="menuitem" onClick={() => { void importDirectoryChildren(contextCard.id); setCanvasContextMenu(null); }}>{t("导入下级目录")}</button>}
                {enabled("canvas.layout") && <button role="menuitem" disabled={importingStructure || pendingExplanationIds.size > 0 || !canvasNodes.some(node => node.parentNodeId === contextCard.id && (node.type === "folder" || node.type === "file"))} onClick={() => { compactDirectory(contextCard.id); setCanvasContextMenu(null); }}>{t("紧凑子目录间距")}</button>}
              </>}
              {canEdit && enabled("canvas.engineering") && actions.canReadFile(contextCard) && <button role="menuitem" disabled={importingStructure} onClick={() => { void readEngineeringFileBody(contextCard.id); setCanvasContextMenu(null); }}>{t("读取文件本体")}</button>}
              <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "maximize")}>{contextCard.maximized ? t("还原卡片大小") : t("放大卡片")}</button>
              {contextCard.type === "folder" && <button role="menuitem" onClick={() => { toggleDirectory(contextCard.id); setCanvasContextMenu(null); }}>{directoryIsExpanded(contextCard.id) ? t("收起目录") : t("展开目录")}</button>}
            </>}
            <button role="menuitem" onClick={() => { actions.collapseCards(contextCards.map(node => node.id), !contextCards.every(node => node.collapsed)); setCanvasContextMenu(null); }}>{contextCards.every(node => node.collapsed) ? t("展开卡片") : t("缩略卡片")}</button>
            {canEdit && <button role="menuitem" className="danger" onClick={() => { removeCanvasNodes(contextCards.flatMap(node => [...(foldedByRepresentative.get(node.id)?.nodeIds ?? [node.id])])); setCanvasContextMenu(null); }}>{t("删除选中卡片")}</button>}
          </>}
          {((canEdit && contextCard && contextCard.type !== "folder") || canvasContextMenu.selection) && <details className="canvas-more-actions"><summary>{t("更多操作")}</summary>
            {contextCard && <>
              {canvasContextMenu.selection && <>
                {canUseAi && !contextCard.title.trim() && contextCard.content.trim() && <button role="menuitem" onClick={() => actions.requestTitle(contextCard.id)}>{t(presentationOf(contextCard)?.autoTitle?.status === "failed" ? "重试生成标题" : "生成标题")}</button>}
                {canEdit && <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => editNodeBody(contextCard.id)}>{t("编辑正文")}</button>}
              </>}
              {canvasContextMenu.selection && <>
              {canEdit && contextCard.type === "folder" && <>
                {enabled("canvas.engineering") && <button role="menuitem" onClick={() => { void importDirectoryChildren(contextCard.id); setCanvasContextMenu(null); }}>{t("导入下级目录")}</button>}
                {enabled("canvas.layout") && <button role="menuitem" disabled={importingStructure || pendingExplanationIds.size > 0 || !canvasNodes.some(node => node.parentNodeId === contextCard.id && (node.type === "folder" || node.type === "file"))} onClick={() => { compactDirectory(contextCard.id); setCanvasContextMenu(null); }}>{t("紧凑子目录间距")}</button>}
              </>}
              {canEdit && enabled("canvas.engineering") && actions.canReadFile(contextCard) && <button role="menuitem" disabled={importingStructure} onClick={() => { void readEngineeringFileBody(contextCard.id); setCanvasContextMenu(null); }}>{t("读取文件本体")}</button>}
              </>}
              {canEdit && contextCard.type !== "folder" && <>
                <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => pickNodeAttachment(contextCard.id)}>{t("附件")}</button>
                <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "media")}>{t("管理附件与链接")}</button>
                {enabled("canvas.drawing") && <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "sketch")}>{t("草图")}</button>}
                <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "html")}>{htmlPendingIds.has(contextCard.id) ? t("HTML 展示 · 正在生成") : t("HTML 展示")}</button>
                <button role="menuitem" disabled={!canUseAi || Boolean(busyNodeId) || pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "question")}>{t("继续提问")}</button>
                {enabled("favorites") && <button role="menuitem" disabled={Boolean(busyNodeId) || pendingExplanationIds.has(contextCard.id) || Boolean(contextCard.cardId || contextCard.collectionCardId || collectionCardIds.get(contextCard.id))} onClick={() => { void actions.collectCard(contextCard.id); setCanvasContextMenu(null); }}>{t("收藏卡片")}</button>}
              </>}
              {canvasContextMenu.selection && <>
              <button role="menuitem" disabled={pendingExplanationIds.has(contextCard.id)} onClick={() => runCardAction(contextCard.id, "maximize")}>{contextCard.maximized ? t("还原卡片大小") : t("放大卡片")}</button>
              {contextCard.type === "folder" && <button role="menuitem" onClick={() => { toggleDirectory(contextCard.id); setCanvasContextMenu(null); }}>{directoryIsExpanded(contextCard.id) ? t("收起目录") : t("展开目录")}</button>}              </>}
            </>}
            {canvasContextMenu.selection && <>
            <button role="menuitem" onClick={() => { actions.collapseCards(contextCards.map(node => node.id), !contextCards.every(node => node.collapsed)); setCanvasContextMenu(null); }}>{contextCards.every(node => node.collapsed) ? t("展开卡片") : t("缩略卡片")}</button>
            {canEdit && <button role="menuitem" className="danger" onClick={() => { removeCanvasNodes(contextCards.flatMap(node => [...(foldedByRepresentative.get(node.id)?.nodeIds ?? [node.id])])); setCanvasContextMenu(null); }}>{t("删除选中卡片")}</button>}            </>}
          </details>}
        </>}
        </> }
      </CanvasContextMenuSurface>);
}
