import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { t } from "./i18n";
import "./canvasFileDrop.css";

type Destination = { nodeId?: string; error?: string; box?: { left: number; top: number; width: number; height: number } };
type Options = {
  surface: RefObject<HTMLDivElement | null>;
  canvasId: string;
  canEdit: boolean;
  engineering: boolean;
  localEntry?:{accepts:(transfer:DataTransfer)=>boolean;place:(transfer:DataTransfer,point:{x:number;y:number})=>void};
  cardError: (id: string) => string | undefined;
  onFiles: (files: File[], point: { x: number; y: number }, nodeId?: string) => void;
  onFolder: (event: DragEvent<HTMLDivElement>) => void;
  onNotice: (message: string) => void;
};
const hasFiles = (transfer: DataTransfer) => Array.from(transfer.types).includes("Files");

export function useCanvasFileDrop(options: Options) {
  const { surface, canEdit, engineering, cardError, onFiles, onFolder, onNotice } = options;
  const [hint, setHint] = useState<Destination | null>(null);
  const [dragging, setDragging] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clear = () => { clearTimeout(timeout.current); setHint(null); setDragging(false); };
  const touch = () => { clearTimeout(timeout.current); timeout.current = setTimeout(clear, 1200); };
  useEffect(() => {
    const enter = (event: globalThis.DragEvent) => { if (event.dataTransfer && hasFiles(event.dataTransfer)) { setDragging(true); touch(); } };
    const leave = (event: globalThis.DragEvent) => { if (!event.relatedTarget) clear(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    window.addEventListener("dragenter", enter, true);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", clear, true);
    window.addEventListener("dragend", clear);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", clear);
    return () => {
      clearTimeout(timeout.current);
      window.removeEventListener("dragenter", enter, true);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", clear, true);
      window.removeEventListener("dragend", clear);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", clear);
    };
  }, []);
  useEffect(clear, [options.canvasId, canEdit]);

  function destination(event: DragEvent<HTMLDivElement>): Destination {
    if (!canEdit) return { error: t("当前画布只读，不能加入文件") };
    let target = event.target instanceof Element ? event.target : null;
    // Drawing/eraser overlays must not turn a drop over a card into a background drop.
    if (target?.closest(".canvas-draw-surface,.canvas-eraser-surface")) {
      target = document.elementsFromPoint(event.clientX, event.clientY).find(element =>
        surface.current?.contains(element) && !element.closest(".canvas-draw-surface,.canvas-eraser-surface")) || target;
    }
    const card = target?.closest<HTMLElement>("[data-canvas-selection-card]")
      ?? target?.closest(".react-flow__node")?.querySelector<HTMLElement>("[data-canvas-selection-card]");
    if (card && surface.current?.contains(card)) {
      const nodeId = card.dataset.canvasSelectionCard!;
      const rect = card.getBoundingClientRect(), root = surface.current.getBoundingClientRect();
      return { nodeId, error: cardError(nodeId), box: { left: rect.left - root.left, top: rect.top - root.top, width: rect.width, height: rect.height } };
    }
    if (target?.closest(".react-flow__node")) return { error: t("请拖到卡片或画布空白处；收起的连通图请先展开") };
    if (target?.closest(".react-flow__panel,.canvas-left-dock,.canvas-view-tools,.canvas-context-menu,.canvas-context-basket,button,input,textarea,select")) return { error: t("请拖到卡片或画布空白处") };
    return {};
  }
  function over(event: DragEvent<HTMLDivElement>) {
    if(options.localEntry?.accepts(event.dataTransfer)){
      event.preventDefault();event.stopPropagation();
      event.dataTransfer.dropEffect=canEdit&&!destination(event).error&&!(event.target as Element).closest(".canvas-right-dock")?"copy":"none";
      return;
    }
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault(); event.stopPropagation();
    const next = destination(event);
    event.dataTransfer.dropEffect = next.error ? "none" : "copy";
    setDragging(true); setHint(next); touch();
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    if(options.localEntry?.accepts(event.dataTransfer)){
      event.preventDefault();event.stopPropagation();clear();
      if(canEdit&&!destination(event).error&&!(event.target as Element).closest(".canvas-right-dock"))
        options.localEntry.place(event.dataTransfer,{x:event.clientX,y:event.clientY});
      return;
    }
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault(); event.stopPropagation(); clear();
    const target = destination(event);
    if (target.error) { onNotice(target.error); return; }
    const folders = Array.from(event.dataTransfer.items).some(item => item.kind === "file" && item.webkitGetAsEntry?.()?.isDirectory);
    if (folders) {
      if (engineering && !target.nodeId) onFolder(event);
      else onNotice(t("文件夹请拖到画布空白处导入结构；卡片内请拖入具体文件。"));
      return;
    }
    const files = Array.from(event.dataTransfer.files);
    if (!files.length) { onNotice(t("没有读取到文件，请从文件管理器重新拖入。")); return; }
    onFiles(files, { x: event.clientX, y: event.clientY }, target.nodeId);
  }
  return {
    dragging,
    events: {
      onDragEnterCapture: over, onDragOverCapture: over, onDropCapture: drop,
      onDragLeaveCapture: (event: DragEvent<HTMLDivElement>) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) clear();
      }
    },
    overlay: hint && <>
      <div aria-hidden="true" className={`canvas-file-drop-outline${hint.nodeId ? " is-card" : ""}${hint.error ? " is-blocked" : ""}`} style={hint.box} />
      <div className="canvas-file-drop-hint" role="status">
        <strong>{hint.error || (hint.nodeId ? t("松开，将文件加入这张卡片") : t("松开，新建文件卡片"))}</strong>
        {!hint.error && <span>{hint.nodeId ? t("保留原文，追加多模态附件") : engineering ? t("文件夹仍按目录结构导入") : t("图片、PDF、音视频、文本及其他文件")}{" · "}{t("公测：单个 ≤ 30 MB，每批 ≤ 10 个 / 150 MB；开发者不限")}</span>}
      </div>
    </>
  };
}
