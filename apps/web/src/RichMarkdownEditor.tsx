import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { EditorState, NodeSelection, TextSelection, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { createPortal } from "react-dom";
import { CodeCopyButton, editableCodeBlock } from "./MarkdownCodeBlock";
import { Slice, type Node as DocumentNode } from "prosemirror-model";
import { baseKeymap, chainCommands, exitCode, newlineInCode, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { closeHistory, history, undo, redo } from "prosemirror-history";
import { splitListItem, liftListItem, sinkListItem } from "prosemirror-schema-list";
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { markdownClipboardDocument, parseRichMarkdown, restoreClipboardLineBreaks, richMarkdownSchema as schema, serializeRichMarkdown } from "./richMarkdown";
import { markdownColor, markdownFontSize } from "./markdownTextStyles";
import { inlineImageWidth, inlineImageLayout, inlineImageTitle, type InlineImageLayout } from "./inlineImageSizing";
import { inlineImageNodeView } from "./InlineImageResize";
import { defaultBlockStyle, markdownBlockStyle, type MarkdownBlockStyle } from "./markdownBlockStyles";
import { safeImageUrl, ATTACHMENT_PREFIX } from "./inlineImages";
import type { CanvasMedia } from "./types";
import { t } from "./i18n";
import { ContextualEditorToolbar, editorToolbarAnchor } from "./ContextualEditorToolbar";
import "prosemirror-view/style/prosemirror.css";
import "./richMarkdown.css";
import "./inlineImageLayout.css";

export type RichMarkdownHandle = { insertImages: (items: CanvasMedia[], commit: (value: string) => void) => void; focus: () => void };
const insertLineBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.canReplaceWith($from.index(), $from.index(), schema.nodes.hard_break)) return false;
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
  return true;
};
type Props = {
  value: string; media: CanvasMedia[]; onChange: (value: string) => void; disabled?: boolean; maxLength?: number;
  className?: string; label?: string; placeholder?: string; autoFocus?: boolean; rows?: number;
  onPasteImages: (event: ClipboardEvent) => boolean;
  modeControl?: ReactNode;
  floatingToolbarOwner?: string;
  initialSelection?: () => { text: string; anchor: number; head: number } | undefined;
};
export const RichMarkdownEditor = forwardRef<RichMarkdownHandle, Props>(function RichMarkdownEditor(props, ref) {
  const host = useRef<HTMLDivElement>(null), editor = useRef<EditorView | null>(null), latest = useRef(props);
  const codeButtons = useRef(new Map<HTMLElement, () => string>());
  latest.current = props;
  const lastValue = useRef(props.value), [revision, setRevision] = useState(0), [size, setSize] = useState("");
  const sizeInput = useRef<HTMLInputElement>(null), sizeEditing = useRef(false), sizeDirty = useRef(false);
  const [error, setError] = useState("");
  const [colorSetting, setColorSetting] = useState<string | null>(null);
  const imageUrl = (node: DocumentNode) => {
    let url = node.attrs.src;
    if (url.startsWith(ATTACHMENT_PREFIX)) {
      try { url = latest.current.media.find(item => item.id === decodeURIComponent(url.slice(ATTACHMENT_PREFIX.length)))?.url || ""; } catch { url = ""; }
    }
    return safeImageUrl(url);
  };
  useImperativeHandle(ref, () => ({
    focus: () => editor.current?.focus(),
    insertImages(items, commit) {
      const view = editor.current;
      if (!view) return;
      const fragment = schema.node("paragraph", null, items.map(item => schema.nodes.image.create({ src: ATTACHMENT_PREFIX + encodeURIComponent(item.id), alt: item.title, title: null }))).content;
      const tr = view.state.tr.replaceSelection(new Slice(fragment, 0, 0));
      const value = serializeRichMarkdown(tr.doc);
      if (latest.current.maxLength && value.length > latest.current.maxLength) { setError(t("内容超过长度限制")); return; }
      lastValue.current = value;
      // The attachment must exist before the image node view resolves its URL.
      commit(value);
      view.updateState(view.state.apply(tr));
      setRevision(n => n + 1); view.focus();
    }
  }), []);
  useLayoutEffect(() => {
    const doc = parseRichMarkdown(latest.current.value);
    lastValue.current = latest.current.value;
    const range = latest.current.initialSelection?.();
    const block = doc.firstChild;
    // Native offsets map directly only to a single text-only block. The
    // ProseMirror document adds one opening token before its first character.
    const selection = range && doc.childCount === 1 && block?.isTextblock
      && block.textContent === range.text && block.content.size === range.text.length
      && [range.anchor, range.head].every(p => Number.isInteger(p) && p >= 0 && p <= range.text.length)
      ? TextSelection.create(doc, range.anchor + 1, range.head + 1) : undefined;
    const state = EditorState.create({ doc, selection, plugins: [history(), inputRules({ rules: [
      ...[[/\*\*([^*]+)\*\*$/, "strong"], [/~~([^~]+)~~$/, "strike"], [/`([^`]+)`$/, "code"]].map(([pattern, name]) => new InputRule(pattern as RegExp, (state, match, start, end) =>
        state.tr.insertText(match[1], start, end).addMark(start, start + match[1].length, schema.marks[name as string].create()).removeStoredMark(schema.marks[name as string]))),
      textblockTypeInputRule(/^(#{1,6})\s$/, schema.nodes.heading, match => ({ level: match[1].length })),
      textblockTypeInputRule(/^```([\w-]*)\s$/, schema.nodes.code_block, match => ({ params: match[1] })),
      wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote), wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, schema.nodes.ordered_list, match => ({ order: Number(match[1]) }))
    ] }), keymap({
      "Mod-z": undo, "Mod-y": redo, "Mod-Shift-z": redo,
      "Mod-b": toggleMark(schema.marks.strong), "Mod-i": toggleMark(schema.marks.em), "Mod-u": toggleMark(schema.marks.underline),
      Enter: splitListItem(schema.nodes.list_item),
      "Shift-Enter": chainCommands(newlineInCode, insertLineBreak), "Mod-Enter": chainCommands(exitCode, insertLineBreak),
      "Shift-Tab": liftListItem(schema.nodes.list_item), Tab: sinkListItem(schema.nodes.list_item)
    }), keymap(baseKeymap)] });
    const view = new EditorView(host.current!, {
      state, editable: () => !latest.current.disabled,
      attributes: { class: `markdown-content rich-markdown-input ${latest.current.className || ""}`, role: "textbox", "aria-multiline": "true", "aria-label": latest.current.label || t("卡片正文"), "data-placeholder": latest.current.placeholder || "", ...(latest.current.className?.includes("node-content-editor") ? { "data-canvas-selection-content": "" } : {}) },
      clipboardTextParser: text => Slice.maxOpen(parseRichMarkdown(text).content),
      handlePaste: (view, event, slice) => {
        if (latest.current.disabled) return false;
        const inCode = view.state.selection.$from.parent.type.spec.code || schema.marks.code.isInSet(view.state.storedMarks || view.state.selection.$from.marks());
        const data = event.clipboardData, text = data?.getData("text/plain") || "";
        const doc = !inCode && markdownClipboardDocument(text, data?.getData("text/html"));
        if (!doc && latest.current.onPasteImages(event)) return true;
        if (inCode) return false;
        const pasted = doc ? Slice.maxOpen(doc.content) : data?.types.includes("text/html") && restoreClipboardLineBreaks(text, slice);
        if (!pasted) return false;
        event.preventDefault();
        view.dispatch(view.state.tr.replaceSelection(pasted).setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
        return true;
      },
      handleDOMEvents: { "cg-place-text-caret": (view, event) => {
        const point = (event as CustomEvent<{node: Node; offset: number}>).detail;
        if (!point || latest.current.disabled || !view.dom.contains(point.node)) return false;
        const position = view.posAtDOM(point.node, point.offset);
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position))).setMeta("addToHistory", false).scrollIntoView());
        view.focus(); return true;
      }, "cg-insert-markdown": (view, event) => {
        const text = (event as CustomEvent<string>).detail;
        if (latest.current.disabled || typeof text !== "string") return false;
        view.dispatch(view.state.tr.replaceSelection(Slice.maxOpen(parseRichMarkdown(text).content)).scrollIntoView());
        event.preventDefault(); return true;
      } },
      handleClick: (_view, _pos, event) => Boolean((event.target as Element)?.closest("a") && (event.preventDefault(), true)),
      nodeViews: {
        image: (node, view, getPos) => inlineImageNodeView(node, view, getPos, {url: imageUrl, disabled: () => Boolean(latest.current.disabled)}),
        code_block: () => editableCodeBlock(codeButtons.current)
      },
      dispatchTransaction(tr) {
        const value = tr.docChanged ? serializeRichMarkdown(tr.doc) : lastValue.current;
        if (tr.docChanged && latest.current.maxLength && value.length > latest.current.maxLength) { setError(t("内容超过长度限制")); return; }
        view.updateState(view.state.apply(tr));
        if (tr.docChanged) { lastValue.current = value; latest.current.onChange(value); setError(""); }
        setRevision(n => n + 1);
      }
    });
    editor.current = view; setRevision(n => n + 1);
    if (latest.current.autoFocus) view.focus();
    return () => { editor.current = null; view.destroy(); };
  }, []);
  useLayoutEffect(() => {
    const view = editor.current;
    if (!view) return;
    view.setProps({ editable: () => !props.disabled });
    if (props.value !== lastValue.current) {
      const doc = parseRichMarkdown(props.value), anchor = Math.min(view.state.selection.from, doc.content.size);
      lastValue.current = props.value;
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content).setMeta("addToHistory", false);
      tr.setSelection(TextSelection.near(tr.doc.resolve(anchor)));
      view.updateState(view.state.apply(tr)); setRevision(n => n + 1);
    }
  }, [props.value, props.disabled]);
  const run = (command: Command, focus = true) => { const view = editor.current; if (view && !props.disabled) { if (focus) view.focus(); command(view.state, view.dispatch, view); } };
  const active = (name: string) => {
    const state = editor.current?.state;
    return Boolean(state && (state.selection.empty ? schema.marks[name].isInSet(state.storedMarks || state.selection.$from.marks()) : state.doc.rangeHasMark(state.selection.from, state.selection.to, schema.marks[name])));
  };
  useLayoutEffect(() => {
    if (sizeEditing.current) return;
    const state = editor.current?.state;
    const mark = state && schema.marks.font_size.isInSet(state.storedMarks || state.selection.$from.marks());
    setSize(mark ? String(mark.attrs.size) : "");
  }, [revision]);
  const applySize = (focus = true) => {
    if (!sizeDirty.current) return;
    const selectedSize = sizeInput.current?.value ?? size;
    if (selectedSize && markdownFontSize(selectedSize) === null) { setError(t("字号范围为 8–96 px")); return; }
    sizeDirty.current = false;
    run((state, dispatch) => {
      const { from, to, empty } = state.selection, type = schema.marks.font_size;
      let tr = state.tr;
      if (empty) { tr = selectedSize ? tr.addStoredMark(type.create({ size: Number(selectedSize) })) : tr.removeStoredMark(type); }
      else { tr.removeMark(from, to, type); if (selectedSize) tr.addMark(from, to, type.create({ size: Number(selectedSize) })); }
      dispatch?.(tr); return true;
    }, focus);
    setError("");
  };
  const selected = editor.current?.state.selection;
  const selectedImage = selected instanceof NodeSelection && selected.node.type === schema.nodes.image ? selected.node : null;
  const imageTitle = selectedImage?.attrs.title || "";
  const applyImage = (changes: { width?: number; layout?: InlineImageLayout }) => run((state, dispatch) => {
    const selection = state.selection;
    if (!(selection instanceof NodeSelection) || selection.node.type !== schema.nodes.image) return false;
    const tr = state.tr.setNodeMarkup(selection.from, undefined, { ...selection.node.attrs, title: inlineImageTitle(selection.node.attrs.title || "", changes) || null });
    tr.setSelection(NodeSelection.create(tr.doc, selection.from));
    dispatch?.(closeHistory(tr));
    return true;
  }, false);
  const color = (name: string, fallback: string) => {
    const state = editor.current?.state;
    return state && schema.marks[name].isInSet(state.storedMarks || state.selection.$from.marks())?.attrs.color || fallback;
  };
  const applyColor = (name: string, value?: string) => run((state, dispatch) => {
    const normalized = value === undefined ? undefined : markdownColor(value);
    if (normalized === null) return false;
    const { from, to, empty } = state.selection, type = schema.marks[name];
    let tr = state.tr;
    if (empty) tr = normalized ? tr.addStoredMark(type.create({ color: normalized })) : tr.removeStoredMark(type);
    else { tr.removeMark(from, to, type); if (normalized) tr.addMark(from, to, type.create({ color: normalized })); }
    dispatch?.(closeHistory(tr)); return true;
  }, false);
  const blockStyle = (() => {
    const selection = editor.current?.state.selection;
    if (selection) for (let depth = selection.$from.depth; depth > 0; depth--) {
      const node = selection.$from.node(depth); if (["paragraph", "heading"].includes(node.type.name)) return markdownBlockStyle(node.attrs);
    }
    return defaultBlockStyle;
  })();
  const alignable = (name: string) => ["paragraph", "heading", "table_cell", "table_header"].includes(name);
  const selectedAlignments = new Set<string>();
  if (selected && !selected.empty) editor.current!.state.doc.nodesBetween(selected.from, selected.to, node => {
    if (alignable(node.type.name)) selectedAlignments.add(node.attrs.blockAlign || node.attrs.align || "left");
  });
  const alignment = selectedAlignments.size > 1 ? "mixed" : [...selectedAlignments][0] || blockStyle.blockAlign;
  const applyBlock = (patch: Partial<MarkdownBlockStyle>) => run((state, dispatch) => {
    const positions = new Set<number>(), {from, to, $from, empty} = state.selection;
    if (empty) {
      for (let depth = $from.depth; depth > 0; depth--) if (["paragraph", "heading"].includes($from.node(depth).type.name)) {positions.add($from.before(depth)); break;}
    } else state.doc.nodesBetween(from, to, (node, pos) => {if (["paragraph", "heading"].includes(node.type.name) || patch.blockAlign && alignable(node.type.name)) positions.add(pos);});
    if (!positions.size) return false;
    const tr = closeHistory(state.tr);
    for (const pos of positions) {
      const node = tr.doc.nodeAt(pos)!;
      const attrs = node.type.name.startsWith("table_") ? {align: patch.blockAlign} : markdownBlockStyle({...node.attrs, ...patch});
      tr.setNodeMarkup(pos, undefined, {...node.attrs, ...attrs});
    }
    dispatch?.(tr); return true;
  }, false);
  const colorOptions = [
    { id: 'text_color', label: '文字颜色', reset: '恢复默认文字颜色', value: color('text_color', '#263e35'), apply: (value?: string) => applyColor('text_color', value) },
    { id: 'text_background', label: '文字底色', reset: '清除文字底色', value: color('text_background', '#fff1a8'), apply: (value?: string) => applyColor('text_background', value) },
    { id: 'block_background', label: '段落背景', reset: '清除段落背景', value: blockStyle.blockBackground || '#fff1a8', apply: (value?: string) => applyBlock({ blockBackground: value ?? null }) }
  ];
  const selectedColor = colorOptions.find(option => option.id === colorSetting);
  const toolbar = <div className="rich-toolbar-layout">
    <div className="rich-toolbar-row">
      {props.modeControl}
      {!selectedImage && <>
      {[["strong", "加粗", "B"], ["em", "斜体", "I"], ["underline", "下划线", "U"], ["strike", "删除线", "S"]].map(([mark, label, text]) => <button type="button" key={mark} title={t(label)} aria-label={t(label)} aria-pressed={active(mark)} disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => run(toggleMark(schema.marks[mark]))}>{text}</button>)}
      <input ref={sizeInput} type="number" aria-label={t("字号")} title={t("字号") + " (px)"} placeholder={t("字号")} min={8} max={96} step="0.5" disabled={props.disabled} value={size} onFocus={() => { sizeEditing.current = true; }} onChange={event => { sizeDirty.current = true; setSize(event.target.value); }} onBlur={() => { sizeEditing.current = false; applySize(false); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); applySize(); } }}/>
      </>}
      <button type="button" title={t("撤销")} aria-label={t("撤销文字编辑")} disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => run(undo)}>↶</button>
      <button type="button" title={t("重做")} aria-label={t("重做文字编辑")} disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => run(redo)}>↷</button>
    </div>
    <div className="rich-toolbar-row">
      {selectedImage ? <>

        <select aria-label={t("图片排列")} value={inlineImageLayout(imageTitle)} disabled={props.disabled} onChange={event => applyImage({ layout: event.target.value as InlineImageLayout })}>
          <option value="block">{t("独占一行")}</option><option value="left">{t("居左环绕")}</option><option value="right">{t("居右环绕")}</option><option value="center">{t("图片居中")}</option>
        </select>
        <input key={imageTitle} type="number" aria-label={t("图片宽度百分比")} title={t("图片宽度百分比")} min={10} max={100} step={1} disabled={props.disabled} defaultValue={inlineImageWidth(imageTitle) ?? (inlineImageLayout(imageTitle) === "left" || inlineImageLayout(imageTitle) === "right" ? 45 : 100)}
          onBlur={event => { const width = event.currentTarget.valueAsNumber; if (event.currentTarget.validity.valid && Number.isInteger(width)) applyImage({ width }); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}/>
        <button type="button" disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => applyImage({ width: undefined })}>{t("自动适宽")}</button>
            </> : <>
        {colorOptions.map(option => <button type="button" className="rich-color-trigger" key={option.id} aria-label={t(option.label + '设置')} title={t(option.label)} aria-expanded={colorSetting === option.id} disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => setColorSetting(colorSetting === option.id ? null : option.id)}><span aria-hidden="true" style={{ background: option.value }}/></button>)}
      <select aria-label={t("段落水平对齐")} value={alignment} disabled={props.disabled} onChange={event => applyBlock({blockAlign: event.target.value as MarkdownBlockStyle["blockAlign"]})}>
        {alignment === "mixed" && <option value="mixed" disabled>{t("混合对齐")}</option>}
        <option value="left">{t("左对齐")}</option><option value="center">{t("居中对齐")}</option><option value="right">{t("右对齐")}</option>
      </select>
      <input key={blockStyle.blockOpacity} type="number" aria-label={t("段落不透明度百分比")} title={t("段落不透明度百分比")} min={0} max={100} step={1} defaultValue={Math.round(blockStyle.blockOpacity * 100)} disabled={props.disabled}
        onBlur={event => {if (event.currentTarget.value !== "" && event.currentTarget.validity.valid) applyBlock({blockOpacity: event.currentTarget.valueAsNumber / 100});}}
        onKeyDown={event => {if (event.key === "Enter") {event.preventDefault(); event.currentTarget.blur();}}}/>
      </>}
    </div>
    {!selectedImage && selectedColor && <div className="rich-color-settings" role="group" aria-label={t('颜色设置')}>
      <label>{t(selectedColor.label)}<input type="color" aria-label={t(selectedColor.label)} disabled={props.disabled} value={selectedColor.value} onChange={event => selectedColor.apply(event.target.value)}/></label>
      <button type="button" disabled={props.disabled} onMouseDown={event => event.preventDefault()} onClick={() => selectedColor.apply()}>{t(selectedColor.reset)}</button>
      <button type="button" aria-label={t('关闭颜色设置')} title={t('关闭颜色设置')} onMouseDown={event => event.preventDefault()} onClick={() => setColorSetting(null)}>×</button>
    </div>}
  </div>;
  const toolbarAnchor = () => {
    const view = editor.current;
    if (!view) return null;
    const { from, to, head } = view.state.selection;
    const ranges: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    if (from !== to) {
      try {
        const start = view.domAtPos(from), end = view.domAtPos(to), range = document.createRange();
        range.setStart(start.node, start.offset); range.setEnd(end.node, end.offset);
        for (const bounds of Array.from(range.getClientRects())) if (bounds.width || bounds.height) ranges.push(bounds);
      } catch { /* Some atom nodes expose only a caret boundary. */ }
    }
    if (!ranges.length) ranges.push(view.coordsAtPos(head));
    return editorToolbarAnchor(view.dom, ranges);
  };
  return <div className="rich-markdown-editor" onKeyDown={event => {
    if (event.key !== "Escape" && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s")) event.stopPropagation();
  }}>
    {props.floatingToolbarOwner ? editor.current && <ContextualEditorToolbar ownerId={props.floatingToolbarOwner} getEditor={() => editor.current?.dom ?? null} getAnchor={toolbarAnchor} revision={revision} disabled={props.disabled}>{toolbar}</ContextualEditorToolbar>
      : <div className="rich-markdown-toolbar" role="toolbar" aria-label={t("正文格式")}>{toolbar}</div>}
    <div ref={host} className="rich-markdown-host" style={{ minHeight: props.rows ? `${Math.min(props.rows, 16) * 1.5}em` : undefined }}/>
    {Array.from(codeButtons.current, ([target, readCode]) => createPortal(<CodeCopyButton readCode={readCode}/>, target))}
    {error && <span className="inline-image-error" role="alert">{error}</span>}
  </div>;
});
