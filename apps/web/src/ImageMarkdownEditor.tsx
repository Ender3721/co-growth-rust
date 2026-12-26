import { t, useUiLanguage } from "./i18n";
import { useEffect, useId, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes, type HTMLAttributes } from "react";
import { flushSync } from "react-dom";
import type { CanvasMedia } from "./types";
import { clipboardImages, clipboardImageReferences, createImageAttachments, IMAGE_ACCEPT, insertImageMarkdown, safeImageUrl } from "./inlineImages";
import { MarkdownContent } from "./MarkdownContent";
import { resizeInlineImage, arrangeInlineImage } from "./inlineImageSizing";
import { RichMarkdownEditor, type RichMarkdownHandle } from "./RichMarkdownEditor";
import { ContextualEditorToolbar, textareaToolbarAnchor } from "./ContextualEditorToolbar";
import "./inlineImages.css";

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value"> & {
  value: string;
  media?: CanvasMedia[];
  onInsert: (value: string, added: CanvasMedia[]) => void;
  onBusyChange?: (busy: boolean) => void;
  onPending?: (promise: Promise<void>) => void;
  visual?: boolean;
  onValueChange?: (value: string) => void;
  modeRequest?: { source: boolean; revision: number };
  autoSizeSource?: boolean;
  imageTools?: boolean;
  floatingToolbar?: boolean;
};

export function ImageMarkdownEditor({ value, media = [], onInsert, onBusyChange, onPending, visual = false, onValueChange, modeRequest, autoSizeSource = false, imageTools = true, floatingToolbar = false, ...props }: Props) {
  useUiLanguage();
  const toolbarOwner = useId();
  const ownToolbar = (target: EventTarget | null) => target instanceof Element && target.closest("[data-rich-toolbar-owner]")?.getAttribute("data-rich-toolbar-owner") === toolbarOwner;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const rich = useRef<RichMarkdownHandle>(null);
  const [source, setSource] = useState(Boolean(modeRequest?.source));
  useLayoutEffect(() => {
    if (!modeRequest) return;
    setSource(modeRequest.source);
    const frame = requestAnimationFrame(() => modeRequest.source ? textarea.current?.focus({ preventScroll: true }) : rich.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [modeRequest]);
  const visualMode = visual && !source;
  useLayoutEffect(() => {
    const editor = textarea.current;
    if (!autoSizeSource || visualMode || !editor) return;
    const fit = () => {
      const scroll = editor.closest<HTMLElement>(".card-reader-scroll");
      const top = scroll?.scrollTop ?? 0;
      editor.style.height = "0px";
      editor.style.height = `${editor.scrollHeight}px`;
      if (scroll) scroll.scrollTop = top;
    };
    fit();
    let width = editor.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== editor.clientWidth) { width = editor.clientWidth; fit(); }
    });
    observer.observe(editor);
    return () => observer.disconnect();
  }, [autoSizeSource, visualMode, value]);
  const pickedRange = useRef<{ start: number; end: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const reading = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const latest = useRef({ value, onInsert, onBusyChange });
  latest.current = { value, onInsert, onBusyChange };
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (reading.current) latest.current.onBusyChange?.(false); }; }, []);

  const selection = () => ({
    start: textarea.current?.selectionStart ?? value.length,
    end: textarea.current?.selectionEnd ?? value.length
  });
  function insert(items: CanvasMedia[], added: CanvasMedia[], range: { start: number; end: number }) {
    if (visualMode && rich.current) {
      rich.current.insertImages(items, next => flushSync(() => latest.current.onInsert(next, added)));
      return;
    }
    const result = insertImageMarkdown(latest.current.value, range.start, range.end, items);
    flushSync(() => latest.current.onInsert(result.value, added));
    const editor = textarea.current;
    if (editor && document.activeElement?.closest(".image-markdown-editor") === editor.parentElement?.closest(".image-markdown-editor")) {
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(result.cursor, result.cursor);
    }
  }
  function readImages(files: File[], range = selection(), references: CanvasMedia[] = []) {
    if ((!files.length && !references.length) || reading.current || props.disabled || props.readOnly) return;
    reading.current = true;
    setPending(true);
    setError("");
    onBusyChange?.(true);
    const promise = (async () => {
      try {
        const added = files.length ? await createImageAttachments(files) : references;
        if (alive.current) insert(added, added, range);
      } catch (error) {
        if (alive.current) setError(error instanceof Error ? error.message : t("图片读取失败"));
      } finally {
        reading.current = false;
        if (alive.current) { setPending(false); latest.current.onBusyChange?.(false); }
      }
    })();
    onPending?.(promise);
  }
  const disabled = pending || props.disabled || props.readOnly;
  const richEvents = props as unknown as HTMLAttributes<HTMLDivElement>;
  const modeControl = visual ? <button type="button" className="rich-markdown-mode-toggle" disabled={pending} title={source ? t("切换到可视化编辑") : t("切换到 Markdown 源码")} onMouseDown={event => event.preventDefault()} onClick={() => {
      setSource(!source);
      requestAnimationFrame(() => source ? rich.current?.focus() : textarea.current?.focus({ preventScroll: true }));
    }}>{source ? t("当前：Markdown 源码") : t("当前：可视化")}</button> : null;
  return <div data-rich-editor-owner={toolbarOwner} className={`image-markdown-editor nodrag nopan nowheel${preview ? " showing-preview" : ""}${visualMode ? " visual-mode" : ""}`} onPointerDown={event => event.stopPropagation()}>
    {!visualMode && modeControl && (floatingToolbar ? <ContextualEditorToolbar ownerId={toolbarOwner} getEditor={() => textarea.current} getAnchor={() => textarea.current ? textareaToolbarAnchor(textarea.current) : null} revision={value} disabled={Boolean(disabled)}>{modeControl}</ContextualEditorToolbar> : <div className="inline-image-toolbar">{modeControl}</div>)}
    {visualMode ? <div className="image-markdown-visual" onBlur={event => {
      if (ownToolbar(event.relatedTarget) || event.relatedTarget instanceof Node && event.currentTarget.closest(".image-markdown-editor")?.contains(event.relatedTarget)) return;
      richEvents.onBlur?.(event);
    }} onCompositionStart={richEvents.onCompositionStart} onCompositionEnd={richEvents.onCompositionEnd} onMouseUp={richEvents.onMouseUp}>
      <RichMarkdownEditor ref={rich} floatingToolbarOwner={floatingToolbar ? toolbarOwner : undefined} modeControl={modeControl} value={value} media={media} onChange={next => onValueChange?.(next)} className={props.className} label={props["aria-label"]} placeholder={props.placeholder} autoFocus={props.autoFocus} rows={props.rows} maxLength={props.maxLength} disabled={Boolean(disabled)} onPasteImages={event => {
        const files = clipboardImages(event.clipboardData!);
        const references = files.length ? [] : clipboardImageReferences(event.clipboardData!);
        if (!files.length && !references.length) return false;
        event.preventDefault(); event.stopPropagation(); readImages(files, selection(), references); return true;
      }}/>
    </div> : <textarea {...props} ref={textarea} value={value} readOnly={Boolean(disabled)} aria-busy={pending}
      onBlur={event => { if (!ownToolbar(event.relatedTarget)) props.onBlur?.(event); }}
      onPaste={event => {
        const files = clipboardImages(event.clipboardData);
        const references = files.length ? [] : clipboardImageReferences(event.clipboardData);
        if (!files.length && !references.length) { props.onPaste?.(event); return; }
        event.preventDefault();
        event.stopPropagation();
        readImages(files, selection(), references);
      }} />}
    {imageTools && <div className="inline-image-toolbar">
      <button type="button" disabled={disabled} onClick={() => { pickedRange.current = selection(); fileInput.current?.click(); }}>{t("插入图片")}</button>
      {media.some(item => item.kind === "image" && safeImageUrl(item.url)) && <select aria-label={t("插入已有图片附件")} value="" disabled={disabled} onChange={event => {
        const item = media.find(item => item.id === event.target.value);
        if (item) insert([item], [], selection());
      }}><option value="">{t("已有图片附件…")}</option>{media.filter(item => item.kind === "image" && safeImageUrl(item.url)).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select>}
      <button type="button" onClick={() => setPreview(!preview)} aria-expanded={preview}>{preview ? t("编辑正文") : t("图片预览与尺寸")}</button>
      <span role="status">{pending ? t("正在读取图片…") : t("可直接粘贴图片 · 单张 ≤ 12 MB")}</span>
    </div>}
    <input ref={fileInput} type="file" hidden accept={IMAGE_ACCEPT} multiple onChange={event => {
      const files = Array.from(event.currentTarget.files || []);
      event.currentTarget.value = "";
      readImages(files, pickedRange.current || selection());
      pickedRange.current = null;
    }} />
    {error && <span className="inline-image-error" role="alert">{error}</span>}
    {imageTools && preview && <MarkdownContent className="inline-image-preview" content={value} media={media} onImageWidthChange={disabled ? undefined : (image, width) => {
      const next = resizeInlineImage(latest.current.value, image, width);
      if (next !== latest.current.value) latest.current.onInsert(next, []);
    }} onImageLayoutChange={disabled ? undefined : (image, layout) => {
      const next = arrangeInlineImage(latest.current.value, image, layout);
      if (next !== latest.current.value) latest.current.onInsert(next, []);
    }} />}
  </div>;
}

