import {recipientTitle} from "./canvasAgentIdentity";
import { readingTree } from "./canvasReadingTree";
import { captureReaderClipboard, type ReaderClipboard } from "./canvasReaderClipboard";
import { captureCanvasTextSelection, watchCanvasTextSelection, type CanvasTextSelection } from "./canvasTextSelection";
import { annotationsOf } from "./canvasObjects";
import { useCanvasAnnotations } from "./canvasAnnotations";
import { CanvasReadingMap } from "./CanvasReadingMap";
import { CanvasFormattedTitle } from "./CanvasFormattedTitle";
import { presentationOf } from "./canvasPresentation";
import { ShortcutSettings } from "./ShortcutSettings";
import { shortcutTitle, useShortcutActions } from "./keyboardShortcuts";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { canvasSearchIndex, searchCanvasIndex } from "./canvasSearch";
import { ArrowLeft, BookOpen, Check, Keyboard, LayoutGrid, ListTree, Save, Search, Sparkles, Type, X } from "lucide-react";
import { useStore } from "@xyflow/react";
import { changeOverview, refreshOverview, useOverviewPreferences } from "./canvasOverviewPreference";
import { t } from "./i18n";
import { MarkdownContent } from "./MarkdownContent";
import { BackToTop } from "./BackToTop";
import { BottomNoticeDialogHost } from "./BottomNotice";
import { CardMedia } from "./CardMedia";
import { ImageMarkdownEditor } from "./ImageMarkdownEditor";
import { BodyEditLock } from "./BodyEditLock";
import type { CanvasEdge, CanvasNode } from "./types";
import "./canvasWorkflow.css";

export function CanvasViewTools({ canvasOnly, nodes, reading, onReadingChange, compacted, onCompact, children }: {
  canvasOnly: boolean; nodes: CanvasNode[]; reading: boolean; onReadingChange: (value: boolean) => void;
  compacted?: boolean; onCompact?: () => void; children?: ReactNode;
}) {
  const [panel,setPanel]=useState<"overview" | "help" | null>(null);
  useLayoutEffect(() => { if (canvasOnly) setPanel(null); },[canvasOnly]);
  const help = panel === "help";
  const overview = useOverviewPreferences();
  const full = useStore(state => overview.enabled && state.transform[2] <= overview.percent / 100);
  const [draft,setDraft] = useState<number | null>(null);
  const commitPercent = (value: number) => {
    setDraft(null);
    if (value !== overview.percent) void changeOverview({percent:value});
  };
  const toolsRef = useRef<HTMLElement>(null);
  const keyboardButton = useRef<HTMLButtonElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  useLayoutEffect(() => {
    const element = helpRef.current, dock = toolsRef.current?.closest(".canvas-right-dock");
    if (!help || !element) return;
    const fit = () => { element.style.maxHeight = `${Math.max(80, Math.min(760, window.innerHeight - element.getBoundingClientRect().top - 12))}px`; };
    fit();
    const observer = new ResizeObserver(fit);
    if (dock) observer.observe(dock);
    window.addEventListener("resize", fit);
    return () => { observer.disconnect(); window.removeEventListener("resize", fit); };
  }, [help]);
  const workspaceRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { workspaceRef.current = toolsRef.current?.closest<HTMLElement>(".react-flow")?.parentElement || toolsRef.current; });
  const shortcuts = useShortcutActions(workspaceRef, {
    "canvas.reading": () => onReadingChange(!reading),
    "canvas.compact": onCompact && nodes.length ? onCompact : undefined,
    "canvas.help": () => setPanel(help ? null : "help"),
  });
  return <aside ref={toolsRef} className="canvas-view-tools nodrag nopan nowheel" aria-label={t("画布查看工具")}>
    <div className="canvas-view-buttons">
      <button aria-label={t("简洁模式")} title={shortcutTitle(t("简洁模式"), "canvas.reading", shortcuts) + t("：只显示标题和正文；双击正文编辑，单击选中后可拖动，点击卡片外锁回")} aria-pressed={reading} onClick={()=>onReadingChange(!reading)}><BookOpen size={16}/><span>{t("简洁")}</span></button>
      {onCompact && <button aria-label={t("紧凑布局")} title={shortcutTitle(t(compacted ? "还原紧凑前的布局，保留内容修改和新增卡片" : "按父子关系紧凑排列，再次点击可还原布局"), "canvas.compact", shortcuts)} aria-pressed={Boolean(compacted)} onClick={onCompact} disabled={!nodes.length}><LayoutGrid size={16}/><span>{t("紧凑")}</span></button>}
      <button aria-label={t("覆字")} aria-expanded={panel === "overview"} aria-pressed={full} title={full ? t("关闭覆字") : t("设置自动覆字")} onClick={()=>{
        if (full) { setPanel("overview"); if (!overview.saving && overview.ready) void changeOverview({enabled:false}); }
        else setPanel(panel === "overview" ? null : "overview");
      }}><Type size={16}/><span>{t("覆字")}</span></button>
      <button ref={keyboardButton} aria-label={t("操作与快捷键")} title={shortcutTitle(t("操作与快捷键"), "canvas.help", shortcuts)} aria-controls={help ? helpId : undefined} aria-expanded={help} aria-pressed={help} onClick={()=>setPanel(help ? null : "help")}><Keyboard size={16}/></button>
    </div>
    {panel === "overview" && <div className="canvas-overlay-settings">
      <label><input type="checkbox" role="switch" checked={overview.enabled} disabled={!overview.ready || overview.saving} onChange={event=>void changeOverview({enabled:event.target.checked})}/>{t("自动覆字")}</label>
      <input type="range" aria-label={t("完全覆字的缩放比例")} title={t("完全覆字的缩放比例")} min="5" max="100" step="1" value={draft ?? overview.percent} disabled={!overview.ready || !overview.enabled}
        onChange={event=>setDraft(event.target.valueAsNumber)} onPointerUp={event=>commitPercent(event.currentTarget.valueAsNumber)}
        onKeyUp={event=>commitPercent(event.currentTarget.valueAsNumber)} onBlur={event=>{if(draft !== null) commitPercent(event.currentTarget.valueAsNumber);}} onPointerCancel={()=>setDraft(null)}/>
      <output>{draft ?? overview.percent}%</output>
      {overview.error && <button onClick={()=>void refreshOverview()}>{t("同步失败，点击重试")}</button>}
    </div>}
    {children}
    {help&&<div ref={helpRef} id={helpId} className="canvas-keyboard-help" role="region" aria-label={t("操作与快捷键")} onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setPanel(null);keyboardButton.current?.focus();}}}>
      <header className="canvas-keyboard-heading"><strong>{t("操作与快捷键")}</strong><button type="button" aria-label={t("关闭快捷键设置")} title={t("关闭快捷键设置")} onClick={()=>{setPanel(null);keyboardButton.current?.focus();}}><X size={16}/></button></header>
      <ShortcutSettings initialScope="canvas"/>
    </div>}
  </aside>;
}

export function CanvasToolbarSearch({nodes, onLocate, open, setOpen, shortcut}: {
  nodes:CanvasNode[]; onLocate:(id:string)=>void; open:boolean; setOpen:(value:boolean)=>void; shortcut:string;
}) {
  const [query,setQuery] = useState("");
  const index = useMemo(() => open ? canvasSearchIndex(nodes) : [], [nodes, open]);
  const results = searchCanvasIndex(index, query);
  return <div className="canvas-toolbar-search">
    <button type="button" aria-label={t("在画布中查找")} title={shortcut} aria-expanded={open} onClick={()=>setOpen(!open)}><Search size={16}/><span>{t("搜索画布")}</span></button>
    {open && <><input autoFocus type="search" aria-label={t("画布搜索内容")} value={query} placeholder={t("文字、附件名称或图片已识别文字")} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{event.stopPropagation();if(event.key==="Escape")setOpen(false);}}/>
    {results.length > 0 && <div className="canvas-search-panel">
      <div className="canvas-search-results">{results.map(({node,preview})=><button key={node.id} onClick={()=>{
        setOpen(false);
        onLocate(node.id);
      }}><strong>{node.title||"未命名对象"}</strong><span>{preview}</span></button>)}</div>
    </div>}</>}
  </div>;
}

function BranchIcon({inward = false}: {inward?:boolean}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <g transform={inward ? "translate(24 0) scale(-1 1)" : undefined}><path d="M2 12h11m-4-4 4 4-4 4"/><rect x="16" y="8" width="7" height="8" rx="1.5"/></g>
  </svg>;
}

function ReaderBranchButton({expanded = false, disabled, onClick}: {expanded?: boolean; disabled: boolean; onClick: () => void}) {
  const label = t(expanded ? "收回下级卡片" : "在右侧展开下级卡片");
  return <button type="button" className="reader-branch-action markdown-inline-action" disabled={disabled} onClick={onClick}
    title={label} aria-label={label} aria-expanded={expanded}>
    <BranchIcon inward={expanded}/>
  </button>;
}

function RecipientHeading({node}:{node:CanvasNode}){
  return node.agentRecipient?<b className="canvas-agent-addressee">{recipientTitle(node.agentRecipient)}</b>:null;
}
function ReaderChild({node,onSelect,disabled,currentId}: {node:CanvasNode;onSelect:()=>void;disabled:boolean;currentId?:string}) {
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(()=>{if(card.current) return watchCanvasTextSelection(card.current,()=>{});},[node.id]);
  const marks = useMemo(()=>annotationsOf(node),[node.media]);
  useCanvasAnnotations(card,marks,node.content,true,false,"body","reader-");
  useCanvasAnnotations(card,marks,node.title,true,false,"title","reader-");
  return <article ref={card} data-canvas-selection-card="" className="reader-child" data-reader-node={node.id} id={currentId} aria-current={currentId ? true : undefined}>
    <header><RecipientHeading node={node}/><button type="button" data-annotation-title="" disabled={disabled} onClick={event => {
      const selection = window.getSelection();
      if (!event.detail || !selection || selection.isCollapsed || !event.currentTarget.contains(selection.anchorNode)) onSelect();
    }}>{node.title.trim() || t("无标题")}</button></header>
    {node.generation?.status === "pending" && <span className="reader-child-status" role="status">{node.subtitle || t("正在生成…")}</span>}
    <div className="reader-explanation-text" data-canvas-selection-content=""><MarkdownContent content={node.content} media={node.media} htmlPreviewMode="live" readerSourceBlocks/></div>
    <CardMedia media={node.media || []} previewImages content={node.content}/>
  </article>;
}

type ReaderExplain = (source: string, selection: CanvasTextSelection) => void;

export function CanvasReadingDialog({ node, nodes, edges, compact, openMenu, dismissMenu, menuOpen, renderMenu, dialogRef, onSelect, onClose, onBeginEdit, onUpdate, onPendingImage, onSave, saving, dirty, notice, onStop, instantExplain, onToggleInstant, onExplain }: {
  node: CanvasNode; nodes: CanvasNode[]; edges: CanvasEdge[]; compact?: boolean;
  openMenu: (source:CanvasNode, x:number, y:number, selection:CanvasTextSelection | null) => void;
  dismissMenu: () => void; menuOpen: boolean;
  renderMenu: (explain: ReaderExplain, edit:(id:string)=>void, inspect:(id:string)=>void, clipboard: ReaderClipboard | null) => ReactNode;
  instantExplain: boolean; onToggleInstant?: () => void;
  onExplain?: (source: string, selection: CanvasTextSelection, onCreated: (childId: string) => void) => void;
  onSelect: (id: string) => void; onClose: () => void;
  dialogRef: RefObject<HTMLDialogElement | null>;
  onBeginEdit: () => void; onUpdate?: (patch: Partial<CanvasNode>) => void; onPendingImage: (promise: Promise<void>) => void;
  onStop?: () => void; onSave: () => void; saving: boolean; dirty: boolean; notice: string;
}) {
  const dialog = dialogRef, body = useRef<HTMLDivElement>(null), selected = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [editingField, setEditingField] = useState<{ id: string; field: "title" | "content" } | null>(null);
  const [readingImages, setReadingImages] = useState(false);
  const [bodyMode, setBodyMode] = useState({ source: false, revision: 0 });
  const layout = useRef<HTMLDivElement>(null);
  const [mapMode, setMapMode] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [navWidth, setNavWidth] = useState<number | null>(null);
  const [panel, setPanel] = useState<{ source: string; target?: string } | null>(null);
  const branch = panel?.source;
  const tree = useMemo(()=>readingTree(nodes), [nodes]);
  const right = useMemo(() => {
    const index = tree.ordered.findIndex(entry=>entry.node.id === branch);
    if (index < 0) return [];
    let end = index+1;
    while (end<tree.ordered.length && tree.ordered[end].depth>tree.ordered[index].depth) end++;
    return tree.ordered.slice(index+1,end);
  },[tree,branch]);
  const explanationId = useId();
  const directoryTarget = useRef<HTMLDivElement>(null);
  const childrenScroll = useRef<HTMLDivElement>(null);
  const targetVisible = !!panel?.target && right.some(entry => entry.node.id === panel.target);
  useLayoutEffect(() => {
    const list = childrenScroll.current;
    const item = targetVisible && list?.querySelector<HTMLElement>('.reader-child[aria-current="true"]');
    if (item && list) list.scrollTop += item.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const row = directoryTarget.current, directory = row?.parentElement;
    if (row && directory) {
      const bounds = row.getBoundingClientRect(), viewport = directory.getBoundingClientRect();
      if (bounds.top < viewport.top) directory.scrollTop += bounds.top - viewport.top;
      else if (bounds.bottom > viewport.bottom) directory.scrollTop += bounds.bottom - viewport.bottom;
    }
  }, [panel, targetVisible]);
  const currentArticle = useRef<HTMLElement>(null), generationScope = useRef(0);
  const clipboardSelection = useRef<ReaderClipboard | null>(null);
  useLayoutEffect(() => () => { generationScope.current++; }, [node.id]);
  useLayoutEffect(()=>{if(currentArticle.current) return watchCanvasTextSelection(currentArticle.current,()=>{});},[node.id]);
  const marks = useMemo(()=>annotationsOf(node),[node.media]);
  const composing = useRef(false);
  const selectNode = useCallback((id: string) => {
    if (readingImages || composing.current) return;
    setNavOpen(false);
    if (id === node.id) return;
    setPanel(null); dismissMenu(); setEditingField(null); onSelect(id);
  }, [node.id, readingImages, onSelect, dismissMenu]);
  const switchNavigation = () => {
    generationScope.current++;
    dismissMenu();
    setPanel(null);
    setMapMode(!mapMode);
    setNavWidth(mapMode ? null : 50);
  };
  const toggleBranch = () => {
    if (readingImages || composing.current) return;
    generationScope.current++;
    setNavOpen(false);
    setPanel(branch === node.id ? null : { source: node.id });
  };
  const reveal = (target: string) => setPanel({ source: node.id, target });
  const explain: ReaderExplain = (source, selection) => {
    const request = ++generationScope.current;
    onExplain?.(source, selection, childId => {
      if (request === generationScope.current) reveal(childId);
    });
  };
  const finishSelection = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.button !== 0 || event.ctrlKey || composing.current) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("a,button:not([data-annotation-title]),[data-canvas-selection-isolate]")) return;
    const area = target?.closest<HTMLElement>("[data-canvas-selection-card][data-reader-node]");
    const source = area?.dataset.readerNode;
    if (!area || !source || !target?.closest("[data-canvas-selection-content],[data-annotation-title]")) return;
    const selection = captureCanvasTextSelection(area, event.clientY);
    if (!selection) return;
    if (instantExplain && onExplain) { explain(source, selection); return; }
    const existing = nodes.find(child => {
      if (child.parentNodeId !== source || child.type !== "explanation" || child.sourceTerm !== selection.text) return false;
      const style = presentationOf(child);
      return (style?.sourceField ?? "body") === selection.field && style?.imageSource?.key === selection.image?.key
        && style?.imageSource?.start === selection.image?.start;
    });
    if (existing) { generationScope.current++; reveal(existing.id); }
  };
  const context = (event:React.MouseEvent<HTMLDialogElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[role="menu"]')) return;
    const area = target?.closest<HTMLElement>("[data-reader-node]");
    if (!area) return;
    const source = nodes.find(item => item.id === area.dataset.readerNode);
    if (!source) return;
    const selection = captureCanvasTextSelection(area,event.clientY);
    if (!selection && target?.closest("textarea,input,[contenteditable]")) return;
    event.preventDefault(); event.stopPropagation();
    clipboardSelection.current = selection ? captureReaderClipboard(source, area, selection) : null;
    openMenu(source, event.clientX, event.clientY, selection);
  };
  const resizeNav = (percent: number) => setNavWidth(Math.max(18, Math.min(55, percent)));
  const dragNav = (event: React.PointerEvent<HTMLElement>) => {
    const box = layout.current?.getBoundingClientRect();
    if (box?.width && event.currentTarget.hasPointerCapture(event.pointerId)) resizeNav(100 * (event.clientX - box.left) / box.width);
  };
  const editScrollTop = useRef<number | null>(null);
  const editing = editingField?.id === node.id && Boolean(onUpdate) ? editingField.field : null;
  useCanvasAnnotations(currentArticle, marks, node.content, editing !== "content", false, "body", "reader-");
  useCanvasAnnotations(currentArticle, marks, node.title, editing !== "title", false, "title", "reader-");
  const beginEdit = (field: "title" | "content", source = false) => {
    if (onUpdate && !readingImages && !composing.current) {
      if (editing !== field) onBeginEdit();
      if (presentationOf(node)?.autoTitle?.status === "pending") onUpdate({ title: node.title });
      editScrollTop.current = body.current?.scrollTop ?? 0;
      if (field === "content") setBodyMode(previous => ({ source, revision: previous.revision + 1 }));
      setEditingField({ id: node.id, field });
    }
  };
  const close = () => { if (!readingImages && !composing.current) onClose(); };
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.showModal();
    return () => { dialog.current?.close(); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    body.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [node.id]);
  useEffect(() => {
    if (!compact || navOpen) selected.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [node.id, compact, navOpen]);
  useLayoutEffect(() => {
    if (!editing) { editScrollTop.current = null; return; }
    const editor = dialog.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(editing === "title" ? ".canvas-reading-title-editor" : ".canvas-reading-content-editor");
    editor?.focus({ preventScroll: true });
    if (body.current && editScrollTop.current !== null) body.current.scrollTop = editScrollTop.current;
    editScrollTop.current = null;
  }, [editing, node.id, dialog]);
  const editableArea = (field: "title" | "content") => ({
    tabIndex: onUpdate ? 0 : undefined,
    title: onUpdate ? t(field === "title" ? "点击编辑标题" : "点击编辑正文") : undefined,
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      if ((event.target as Element).closest("a,button,input,textarea,select") || window.getSelection()?.toString()) return;
      beginEdit(field);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); beginEdit(field); }
    }
  });
  return <dialog ref={dialog} role="dialog" className="card-reader canvas-reading-dialog" aria-label={t("全屏查看卡片")}
    data-touch-reader={compact || undefined} data-nav-open={compact && navOpen || undefined}
    onMouseUp={finishSelection} onContextMenuCapture={context} onPointerDownCapture={event=>{
      if (menuOpen && !(event.target as Element).closest('[role="menu"]')) dismissMenu();
      if (event.button === 2 && window.getSelection()?.toString() && (event.target as Element).closest("[data-reader-node]")) event.preventDefault();
    }}
    onCancel={event => { event.preventDefault(); if (menuOpen) dismissMenu(); else if (compact && navOpen) setNavOpen(false); else close(); }}
    onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape" && (event.nativeEvent.isComposing || composing.current)) event.preventDefault(); }}
    onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}>
    <header className="card-reader-toolbar">
      <button type="button" className="secondary-button inline" autoFocus aria-label={t("关闭全屏查看")} disabled={readingImages} onClick={close}><ArrowLeft size={18}/>{!compact && t("返回画布")}</button>
      {compact && <button type="button" className="secondary-button inline" aria-expanded={navOpen} aria-label={t("画布标题列表")} disabled={readingImages}
        onClick={() => setNavOpen(value => !value)}><ListTree size={18}/></button>}
      <div className="canvas-reading-actions">
        {onToggleInstant && <button type="button" className="secondary-button inline" aria-pressed={instantExplain}
          title={t(instantExplain ? "关闭后，划词只会选中内容" : "开启后，划词会立即在画布中生成解释卡")} onClick={onToggleInstant}><Sparkles size={16}/>{t("划词即解")}</button>}
        {onStop && <button type="button" className="secondary-button inline" onClick={onStop}>{t("停止生成")}</button>}
        {onUpdate && <><span role="status">{t(saving ? "正在保存…" : dirty ? compact ? "未保存" : "有未保存修改" : "已保存")}</span>
          <BodyEditLock showText={!compact} className="secondary-button inline" locked={editing !== "content"} disabled={readingImages}
            onToggle={() => { if (composing.current) return; setNavOpen(false); if (editing === "content") setEditingField(null); else beginEdit("content"); }} onSource={() => { setNavOpen(false); beginEdit("content", true); }}/>
          {editing && <button type="button" className="secondary-button inline" aria-label={t("完成编辑")} disabled={readingImages} onClick={() => { if (!composing.current) setEditingField(null); }}><Check size={16}/>{!compact && t("完成编辑")}</button>}
          <button type="button" className="secondary-button inline" aria-label={t("保存画布")} disabled={saving || readingImages} onClick={() => { if (!composing.current) onSave(); }}><Save size={16}/>{!compact && t("保存画布")}</button></>}
      </div>
    </header>
    {notice && <p className="canvas-reading-notice" role="status">{notice}</p>}
    <div ref={layout} className={`card-reader-layout reader-split${branch ? " has-explanation" : ""}`}
      style={navWidth === null ? undefined : { "--reader-nav": `${navWidth}%` } as React.CSSProperties}>
      <aside className="card-reader-sidebar">
        <div className="card-reader-list-heading"><strong>{t("当前画布")}</strong>
          <button type="button" className="reader-mode" aria-label={t("切换导航模式")} aria-pressed={mapMode} onClick={switchNavigation}>{t(mapMode ? "二维" : "列举")}</button>
          <span>{t("{0} 项", nodes.length)}</span></div>
        {mapMode ? <CanvasReadingMap nodes={nodes} edges={edges} disabled={readingImages} selected={node.id} onSelect={selectNode}/>
          : <nav className="card-reader-list" aria-label={t("画布标题列表")}>
            {tree.ordered.map(({node:item, depth}) => {
              const current = item.id === node.id;
              const showingExplanation = targetVisible && item.id === panel.target;
              const title = item.title.trim() || t("无标题");
              return <div className="reader-tree-row" key={item.id} data-reader-node={item.id} ref={showingExplanation ? directoryTarget : undefined}
                data-relation={tree.parents.get(node.id)===item.id ? "parent" : tree.parents.get(item.id)===node.id ? "child" : undefined}
                data-depth={depth} style={{ "--reader-levels": depth + 1 } as React.CSSProperties}>
                <span className="reader-level-guides" aria-hidden="true"/>
                <div className="reader-tree-entry">
                  <button type="button" className="reader-title-select" aria-label={title} aria-description={t("第 {0} 级", depth+1)} aria-details={showingExplanation ? explanationId : undefined}
                    ref={current ? selected : undefined} aria-current={current || undefined} disabled={readingImages} onClick={() => selectNode(item.id)}/>
                  <span className="reader-title-caption"><span className="reader-tree-label" aria-hidden="true">{title}</span>
                    {current && (tree.children.has(item.id) || branch === item.id) &&
                      <ReaderBranchButton expanded={branch === item.id} disabled={readingImages} onClick={toggleBranch}/>}
                  </span>
                </div>
              </div>;
            })}
          </nav>}
      </aside>
      <div className="reader-resize" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t("导航栏宽度")}
        aria-valuemin={18} aria-valuemax={55} aria-valuenow={Math.round(navWidth ?? 21)}
        onPointerDown={event => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); } }}
        onPointerMove={dragNav} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onKeyDown={event => {
          const box = layout.current, sidebar = box?.firstElementChild;
          const width = navWidth ?? (box?.clientWidth && sidebar ? 100 * sidebar.clientWidth / box.clientWidth : 21);
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); resizeNav(width + (event.key === "ArrowLeft" ? -3 : 3)); }
        }}/>
      <div ref={body} className="card-reader-scroll canvas-reading-body">
        <article ref={currentArticle} data-canvas-selection-card="" className="card-reader-document" data-reader-node={node.id} aria-labelledby={titleId}>
          <RecipientHeading node={node}/>
          <header className="card-reader-heading" data-annotation-title="">
            <CanvasFormattedTitle key={node.id} node={node} onUpdate={onUpdate} active={editing === "title"} onBegin={() => beginEdit("title")} onEnd={() => setEditingField(null)} headingId={titleId}><h1 id={titleId} className={onUpdate ? "canvas-reading-editable" : undefined} {...editableArea("title")}>{node.title.trim() || t("无标题")}</h1></CanvasFormattedTitle>
          </header>
          {editing === "content" ? <section className="canvas-reading-editor" data-canvas-selection-content="" aria-label={t("编辑卡片内容")}>
            <ImageMarkdownEditor visual floatingToolbar autoSizeSource modeRequest={bodyMode} onValueChange={content => onUpdate?.({ content })} key={node.id} className="canvas-reading-content-editor" aria-label={t("卡片正文")} value={node.content} media={node.media}
              onChange={event => onUpdate?.({ content: event.target.value })}
              onInsert={(content, added) => onUpdate?.({ content, ...(added.length ? { media: [...(node.media || []), ...added] } : {}) })}
              onBusyChange={setReadingImages} onPending={onPendingImage}/>
          </section> : <div className={`canvas-reading-content${onUpdate ? " canvas-reading-editable" : ""}`} {...editableArea("content")} data-canvas-selection-content="">
            {node.content ? <MarkdownContent content={node.content} media={node.media} htmlPreviewMode="live" htmlPreviewSize="reader" readerSourceBlocks/> : <p className="canvas-reading-empty">{t(onUpdate ? "点击这里写正文…" : "卡片暂无正文。")}</p>}</div>}
          <CardMedia media={node.media || []} previewImages content={node.content}/>
        </article>
      </div>
      {branch && <aside className="reader-explanation" aria-label={t("下级卡片")}>
        <header><strong>{t("下级卡片")} · {right.length}</strong>
          <button type="button" aria-label={t("收回下级卡片")} onClick={toggleBranch}><BranchIcon inward/></button></header>
        <div ref={childrenScroll} className="reader-children-scroll" tabIndex={0}>{right.map(({node:child}) => <ReaderChild key={child.id} node={child} currentId={child.id === panel?.target ? explanationId : undefined} onSelect={()=>selectNode(child.id)} disabled={readingImages}/>)}
          {!right.length && <p className="reader-empty-children">{t("还没有下级卡片")}</p>}</div>
      </aside>}
    </div>
    {renderMenu(explain, id => {
      if (readingImages || composing.current) return;
      if (id !== node.id) selectNode(id);
      setBodyMode(previous=>({source:false,revision:previous.revision+1})); setEditingField({id,field:"content"});
    }, selectNode, clipboardSelection.current)}
    <BackToTop scrollRef={body} revision={node.id}/>
    <BottomNoticeDialogHost/>
  </dialog>;
}
