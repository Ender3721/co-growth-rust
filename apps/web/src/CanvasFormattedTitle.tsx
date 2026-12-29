import { useState, useRef, useEffect, useMemo, type ReactNode } from "react";
import { t } from "./i18n";
import { MarkdownContent } from "./MarkdownContent";
import { RichMarkdownEditor } from "./RichMarkdownEditor";
import { parseRichMarkdown, richMarkdownSchema, serializeRichMarkdown } from "./richMarkdown";
import { presentationOf, withPresentation } from "./canvasPresentation";
import type { CanvasNode } from "./types";

export function formattedTitle(node: CanvasNode) {
  const saved = presentationOf(node)?.formattedTitle;
  return saved?.text === node.title && typeof saved.markdown === "string" ? saved.markdown : undefined;
}

function plainTitleMarkdown(title: string) {
  const paragraph = richMarkdownSchema.node("paragraph", null, title ? richMarkdownSchema.text(title) : undefined);
  return serializeRichMarkdown(richMarkdownSchema.node("doc", null, paragraph));
}

/** Keep the searchable title plain. Formatting lives in the existing presentation attachment. */
export function CanvasFormattedTitle({node, onUpdate, children, active, onBegin, onEnd, headingId}: {
  node: CanvasNode; onUpdate?: (patch: Partial<CanvasNode>) => void; children: ReactNode;
  active?: boolean; onBegin?: () => void; onEnd?: () => void; headingId?: string;
}) {
  const [localEditing, setEditing] = useState(false), root = useRef<HTMLDivElement>(null);
  const editing = Boolean(onUpdate && (active ?? localEditing)), markdown = formattedTitle(node);
  const title = node.title;
  // Existing cards can store Markdown even when the user entered only plain text.
  const displayMarkdown = useMemo(() => markdown && title.trim() && markdown !== plainTitleMarkdown(title) ? markdown : undefined, [markdown, title]);
  // Focus can still change the native selection before React replaces the
  // input. Read the final range when the rich editor takes over.
  const previousInput = useRef<HTMLInputElement | null>(null);
  const readSelection = () => {
    const input = previousInput.current;
    if (!input || input.value !== title || displayMarkdown || active !== undefined) return;
    const {selectionStart:start, selectionEnd:end, selectionDirection} = input;
    if (start === null || end === null) return;
    const backward = selectionDirection === "backward";
    return {text: title, anchor: backward ? end : start, head: backward ? start : end};
  };
  const owner = `title-${node.id}`;
  const finish = () => { setEditing(false); onEnd?.(); };
  useEffect(() => {
    if (!editing || active !== undefined) { previousInput.current = null; return; }
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && !root.current?.contains(target) && target.closest("[data-rich-toolbar-owner]")?.getAttribute("data-rich-toolbar-owner") !== owner) setEditing(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    // A transformed canvas can leave the caret offscreen after native horizontal scrolling.
    const revealCaret = () => {
      const field = document.activeElement, selection = window.getSelection();
      if (!(field instanceof HTMLElement) || !root.current?.contains(field) || !field.matches(".node-title-input")
        || !selection?.isCollapsed || !selection.rangeCount || !field.contains(selection.focusNode)
        || field.scrollWidth <= field.clientWidth) return;
      const box = field.getBoundingClientRect(), caret = selection.getRangeAt(0).getBoundingClientRect();
      const scale = box.width / field.offsetWidth;
      if (!scale || !caret.height) return;
      const delta = caret.left < box.left ? caret.left - box.left : caret.right > box.right ? caret.right - box.right : 0;
      if (delta) field.scrollLeft += delta / scale + Math.sign(delta) * 3;
    };
    document.addEventListener("selectionchange", revealCaret);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("selectionchange", revealCaret);
    };
  }, [editing, active, owner]);
  const begin = () => {
    if (!onUpdate || editing) return;
    if (onBegin) onBegin(); else setEditing(true);
  };
  if (!onUpdate && !displayMarkdown) return <>{children}</>;
  return <div ref={root} className="canvas-title-format nodrag nopan"
    onFocusCapture={event => {
      if (!editing && event.target instanceof HTMLInputElement && active === undefined) {
        previousInput.current = event.target;
        begin();
      }
    }}
    onKeyDownCapture={event => {
      if (!editing || event.nativeEvent.isComposing || !["Enter","Escape"].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation(); finish();
    }}>
    {editing && onUpdate ? <RichMarkdownEditor autoFocus initialSelection={readSelection} rows={1} label={t("卡片标题")} className={headingId ? "canvas-reading-title-editor" : "node-title-input"} value={markdown ?? plainTitleMarkdown(title)} media={[]} maxLength={4000}
      floatingToolbarOwner={owner} onPasteImages={()=>false} onChange={value=>{
        const doc = parseRichMarkdown(value), text = doc.textBetween(0, doc.content.size, " ").trim();
        onUpdate({title:text, media:withPresentation(node, {formattedTitle:{text,markdown:value}}).media});
      }}/> : displayMarkdown ? <div id={headingId} className="canvas-formatted-title" data-annotation-title="" role={onUpdate ? "button" : undefined}
        tabIndex={onUpdate ? 0 : undefined} onClick={event => {
          const selection = window.getSelection();
          if (!selection || selection.isCollapsed || !event.currentTarget.contains(selection.anchorNode)) begin();
        }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); begin(); } }}>
        <MarkdownContent content={displayMarkdown}/>
      </div> : children}
  </div>;
}
