import { UI } from "./features/presentation";
import { Compass, Library, Network } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { CanvasProjectPreview } from "./CanvasProjectPreview";
import type { CanvasSummary } from "./types";
import { t } from "./i18n";
import { MULTIMODAL_ACCEPT } from "./canvasFiles";
import type { CanvasDisplayCategory } from "./canvasCategory";
import "./dashboardQuickStart.css";
import type { EngineeringTreeEntry } from "./engineeringFolderTree";

export type StartMode = "question" | "guide" | "engineering";
export type QuickLaunch = { id:string; mode:StartMode; files?:Promise<File[]>; directory?:Promise<EngineeringTreeEntry | undefined> };
export type RecentCanvas = {id:string; title:string; display_category?:CanvasDisplayCategory; updated_at:string};
export type QuickSection = "start" | "canvases" | "cards";
const modes = [
  {mode:"question", name:"新建画布", label:"新建空白画布"},
  {mode:"guide", name:"引领规划", label:"使用引领模式，系统规划项目"},
  {mode:"engineering", name:"源码解析", label:"使用工程模式，开始解析源码"},
] as const;

export function StartPreview({mode}: {mode:StartMode | "note" | "gem" | "review"}) {
  return <span className="canvas-project-preview dashboard-mode-preview" aria-hidden="true">
    <svg viewBox="0 0 90 44" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {mode === "question" && <>
        <path className="dashboard-mode-paper" d="M9 5h39a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H24l-9 6v-6H9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z"/>
        <path d="M14 13h25m-25 7h15"/>
        <path className="dashboard-mode-paper" d="M49 18h31a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4h-3v5l-8-5H49a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4Z"/>
        <path d="M54 27h2m7 0h2m7 0h2"/>
      </>}
      {mode === "guide" && <>
        <path strokeDasharray="3 4" d="M9 34h19a8 8 0 0 0 8-8v-5a8 8 0 0 1 8-8h17"/>
        <circle className="dashboard-mode-paper" cx="10" cy="34" r="5"/><circle className="dashboard-mode-paper" cx="36" cy="24" r="4"/>
        <path className="dashboard-mode-paper" d="M61 30V5h20l-5 6 5 6H61"/><path d="M55 32h13"/>
      </>}
      {mode === "engineering" && <>
        <path className="dashboard-mode-paper" d="M5 5h13l4 4h11v10H5Z"/><path d="M12 20v14h19m-10-9h10"/>
        <rect className="dashboard-mode-paper" x="37" y="7" width="47" height="32" rx="4"/><path d="M38 15h45m-40-4h2m3 0h2m3 10-5 5 5 5m14-10 5 5-5 5m-6-11-3 12"/>
      </>}
      {mode === "note" && <>
        <rect className="dashboard-mode-paper" x="18" y="5" width="39" height="34" rx="4"/>
        <path d="M26 5v34m7-23h15m-15 8h11m-11 8h8M14 12h8m-8 10h8m-8 10h8"/>
        <path className="dashboard-mode-paper" d="m49 29 16-19 6 5-16 19-8 3Z"/>
        <path d="m62 14 6 5m-19 10 6 5M68 5v-3m8 9h4m-7-5 3-3"/>
      </>}
      {mode === "gem" && <>
        <path className="dashboard-mode-paper" d="m29 4 17 9-7 20-17-9Z"/>
        <path d="m27 20 5-11 9 5"/>
        <path className="dashboard-mode-paper" d="m57 10 11 3 6 10-3 11-10 6-12-3-6-10 4-11Z"/>
        <path d="m49 24 3-6 6-3 7 2"/>
        <path className="dashboard-mode-paper" d="m31 23 13 2 5 11-9 7-13-2-5-11Z"/>
        <path d="m28 31 5-4 8 2"/>
      </>}
      {mode === "review" && <>
        <rect className="dashboard-mode-paper" x="31" y="4" width="39" height="29" rx="3"/>
        <rect className="dashboard-mode-paper" x="24" y="10" width="39" height="29" rx="3"/>
        <path d="M33 19h21m-21 7h16m-16 7h11M16 13a14 14 0 0 0-4 25m4-25-8 1m8-1-1 8"/>
      </>}
    </svg>
  </span>;
}

// Open the native chooser during the click. Canvas creation/loading may outlast
// browser user activation. The selected files belong only to this launch.
export function chooseQuickStartFiles(): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true; input.accept = MULTIMODAL_ACCEPT;
    const finish = () => resolve(Array.from(input.files ?? []));
    input.onchange = finish; input.oncancel = finish;
    try { input.click(); } catch { resolve([]); }
  });
}

export function QuickColumn({label, icon, open, reveal, children}: {
  label:string; icon:ReactNode; open:boolean; reveal:()=>void; children:ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  function cancelHover() {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
  }
  useEffect(() => {
    window.addEventListener("blur", cancelHover);
    return () => { cancelHover(); window.removeEventListener("blur", cancelHover); };
  }, []);
  return <section className="dashboard-quick-column" data-expanded={open} aria-label={label}
    onPointerEnter={event => {
      if (event.pointerType === "mouse" && !open) {
        cancelHover();
        hoverTimer.current = window.setTimeout(reveal, 200);
      }
    }} onPointerLeave={cancelHover} onPointerCancel={cancelHover}>
    <UI.Button type="button" className="dashboard-quick-cover" aria-expanded={open} tabIndex={open ? -1 : 0}
      onClick={event=>{cancelHover(); reveal(); if(event.detail===0) requestAnimationFrame(()=>body.current?.querySelector<HTMLElement>("a[href],button:not(:disabled)")?.focus());}}>
      {icon}<strong>{label}</strong>
    </UI.Button>
    <div className="dashboard-quick-body" ref={body} aria-hidden={!open}>{children}</div>
  </section>;
}

export function DashboardQuickStart({expanded,reveal,canvases,workspaceCanvases,personalWorkspaceId,activeWorkspaceId,cards,canStart,loading,onStart,onCanvas,onCard,onAll,onPersonal}: {
  expanded:Partial<Record<QuickSection,boolean>>; reveal:(section:QuickSection)=>void;
  canvases:RecentCanvas[]; workspaceCanvases:CanvasSummary[]; personalWorkspaceId?:string; activeWorkspaceId:string;
  cards:{id:string;title:string;ai_answer:string}[]; canStart:boolean; loading:boolean;
  onPersonal:(kind:"note"|"gem"|"review")=>void;
  onStart:(mode:StartMode, source?:"folder"|"files")=>void; onCanvas:(item:RecentCanvas)=>void; onCard:(id:string)=>void; onAll:(kind:"canvas"|"cards-knowledge")=>void;
}) {
  const sourceDialog = useRef<HTMLDialogElement>(null);
  function startSource(source: "folder" | "files") { sourceDialog.current?.close(); onStart("engineering", source); }
  // The dashboard always shows personal work, even while a team workspace is selected.
  const otherWorkspace = expanded.canvases && activeWorkspaceId !== personalWorkspaceId ? personalWorkspaceId : undefined;
  const [personalPreviews, setPersonalPreviews] = useState<{id:string; canvases:CanvasSummary[]}>();
  useEffect(() => {
    if (!otherWorkspace) return;
    const controller = new AbortController();
    api<{canvases:CanvasSummary[]}>(`/canvases?team_id=${encodeURIComponent(otherWorkspace)}`, {signal:controller.signal})
      .then(data => { if (!controller.signal.aborted) setPersonalPreviews({id:otherWorkspace, canvases:data.canvases}); })
      .catch(() => { /* Titles still open their canvases when previews are unavailable. */ });
    return () => controller.abort();
  }, [otherWorkspace]);
  const previews = activeWorkspaceId === personalWorkspaceId ? workspaceCanvases
    : personalPreviews && personalPreviews.id === personalWorkspaceId ? personalPreviews.canvases : [];
  return <section className="dashboard-quick" aria-labelledby="dashboard-quick-title">
    <dialog ref={sourceDialog} className="confirm-dialog" aria-labelledby="source-choice-title" style={{margin:"auto",border:0,padding:24}}>
      <UI.Heading id="source-choice-title">{t("选择源码解析方式")}</UI.Heading>
      <UI.Body>{t("选择文件夹以解析目录结构，或选择文件解析具体内容。")}</UI.Body>
      <div className="confirm-actions">
        <UI.Button type="button" className="secondary-button inline" onClick={()=>sourceDialog.current?.close()}>{t("取消")}</UI.Button>
        <UI.Button type="button" className="secondary-button inline" disabled={!canStart} onClick={()=>startSource("files")}>{t("解析文件")}</UI.Button>
        <UI.Button type="button" className="primary-button inline" disabled={!canStart} onClick={()=>startSource("folder")}>{t("解析文件夹")}</UI.Button>
      </div>
    </dialog>
    <UI.Heading id="dashboard-quick-title">{t("快速开始")}</UI.Heading>
    <div className="dashboard-quick-columns">
      <QuickColumn label={t("新的探索与构建")} icon={<Compass/>} open={!!expanded.start} reveal={()=>reveal("start")}>
        <a className="text-button dashboard-all" href="#vision">{t("下载更多形态")}</a>
        <div className="dashboard-start-icons">{modes.map(({mode,name,label}) =>
          <UI.Button key={mode} type="button" data-start-mode={mode} title={t(label)} disabled={!canStart} onClick={()=>mode === "engineering" ? sourceDialog.current?.showModal() : onStart(mode)}>
            <StartPreview mode={mode}/><strong>{t(name)}</strong>
          </UI.Button>)}
          <UI.Button type="button" title={t("写下此刻，留下经历")} disabled={!canStart} onClick={()=>onPersonal("note")}><StartPreview mode="note"/><strong>{t("随心小记")}</strong></UI.Button>
          <UI.Button type="button" title={t("查看好友与消息")} disabled={!canStart} onClick={()=>onPersonal("gem")}><StartPreview mode="gem"/><strong>{t("我与好友")}</strong></UI.Button>
          <UI.Button type="button" title={t("阅读、提问与探索")} disabled={!canStart} onClick={()=>onPersonal("review")}><StartPreview mode="review"/><strong>{t("回顾卡片")}</strong></UI.Button>
        </div>
      </QuickColumn>
      <QuickColumn label={t("最近编辑的画布")} icon={<Network/>} open={!!expanded.canvases} reveal={()=>reveal("canvases")}>
        <UI.Button type="button" className="text-button dashboard-all" onClick={()=>onAll("canvas")}>{t("查看全部画布")}</UI.Button>
        <div className="dashboard-recent-list">{canvases.slice(0,6).map(item => {
          const preview = previews.find(canvas => canvas.id === item.id);
          return <article className="canvas-project-card" key={item.id}>
            <UI.Button type="button" className="canvas-project-open" aria-label={item.title} title={item.title} onClick={()=>onCanvas(item)}>
              {preview ? <CanvasProjectPreview canvas={preview}/> : <div className="canvas-project-preview"><div className="canvas-preview-empty"><Network/></div></div>}
              <div className="canvas-project-copy"><h3 data-ui-text="body">{item.title}</h3></div>
            </UI.Button>
          </article>;
        })}</div>
        {!canvases.length && <UI.Note>{loading ? t("加载中…") : t("还没有画布")}</UI.Note>}
      </QuickColumn>
      <QuickColumn label={t("最近收藏的卡片")} icon={<Library/>} open={!!expanded.cards} reveal={()=>reveal("cards")}>
        <UI.Button type="button" className="text-button dashboard-all" onClick={()=>onAll("cards-knowledge")}>{t("查看全部卡片")}</UI.Button>
        <div className="dashboard-recent-list cards">{cards.slice(0,6).map(item =>
          <article key={item.id} className="knowledge-card">
            <div className="knowledge-card-head"><h3 data-ui-text="body"><UI.Button type="button" title={item.title} onClick={()=>onCard(item.id)}>{item.title}</UI.Button></h3></div>
            {item.ai_answer && <blockquote>{item.ai_answer}</blockquote>}
          </article>
        )}</div>
        {!cards.length && <UI.Note>{loading ? t("加载中…") : t("还没有收藏卡片")}</UI.Note>}
      </QuickColumn>
    </div>
  </section>;
}
