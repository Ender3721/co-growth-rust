import { DOMParser as SchemaDOMParser, DOMSerializer, Slice, type Node as RichDocument } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { fromMarkdown } from "mdast-util-from-markdown";
import { canvasSelectionText, selectedOffsets } from "./canvasAnnotations";
import { annotationsOf, annotationRangeText } from "./canvasObjects";
import { formattedTitle } from "./CanvasFormattedTitle";
import { withPresentation } from "./canvasPresentation";
import { parseRichMarkdown, richMarkdownSchema, serializeRichMarkdown } from "./richMarkdown";
import type { CanvasTextSelection } from "./canvasTextSelection";
import type { CanvasNode } from "./types";
import { copyPlainText } from "./textClipboard";

export type ReaderClipboard = {
  nodeId: string;
  text: string;
  html?: string;
  replace?: (current: CanvasNode, replacement: string, rich?: RichDocument | null) => Partial<CanvasNode> | null;
};

// Copy authored markup before the browser adds computed reader fonts and colors.
export function selectedCardHtml(node: CanvasNode, range: Range) {
  const common = range.commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  const root = element?.closest<HTMLElement>("[data-canvas-selection-content],[data-annotation-title]");
  if (!root || range.collapsed || root.hasAttribute("data-canvas-image-text")) return;
  const fragment = document.createElement("div");
  let part: Node = range.cloneContents();
  for (let parent = element; parent && parent !== root; parent = parent.parentElement) {
    const wrapper = parent.cloneNode(false);
    wrapper.appendChild(part);
    part = wrapper;
  }
  fragment.append(part);
  // A selection starting halfway through a list retains the original number.
  const lists = Array.from(root.querySelectorAll("ol")).filter(list => range.intersectsNode(list));
  fragment.querySelectorAll("ol").forEach((list, index) => {
    const original = lists[index];
    if (!original) return;
    const first = Array.from(original.children).filter(item => item.tagName === "LI").findIndex(item => range.intersectsNode(item));
    if (first > 0) list.start = original.start + first;
  });
  fragment.querySelectorAll("[data-canvas-selection-isolate]").forEach(child => child.remove());
  const field = root.hasAttribute("data-annotation-title") ? "title" : "body";
  const highlights = annotationsOf(node).filter(mark => (mark.field ?? "body") === field);
  if (highlights.length) {
    const text = canvasSelectionText(root), { start, end } = selectedOffsets(root, range);
    for (const mark of highlights) {
      const span = annotationRangeText(text, mark);
      if (!span || span.end <= start || span.start >= end) continue;
      const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
      const runs: Text[] = [];
      while (walker.nextNode()) runs.push(walker.currentNode as Text);
      let offset = start;
      for (const run of runs) {
        const from = Math.max(0, span.start - offset), to = Math.min(run.length, span.end - offset);
        offset += run.length;
        if (from >= to) continue;
        const highlight = document.createElement("mark");
        highlight.style.backgroundColor = mark.color;
        const segment = document.createRange();
        segment.setStart(run, from); segment.setEnd(run, to); segment.surroundContents(highlight);
      }
    }
  }
  fragment.querySelectorAll("button,[aria-hidden=true],input,textarea").forEach(child => child.remove());
  const doc = SchemaDOMParser.fromSchema(richMarkdownSchema).parse(fragment);
  if (!doc.textContent.trim()) return;
  const clean = document.createElement("div");
  clean.dataset.cgCardText = "1";
  clean.append(DOMSerializer.fromSchema(richMarkdownSchema).serializeFragment(doc.content));
  return clean.outerHTML;
}

export async function copyReaderText(value: ReaderClipboard, container: HTMLElement) {
  if (value.html && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([value.html], { type: "text/html" }),
        "text/plain": new Blob([value.text], { type: "text/plain" })
      })]);
      return;
    } catch { /* Embedded readers may support only plain text. */ }
  }
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value.text);
  await copyPlainText(value.text, container);
}

export async function readReaderClipboard() {
  if (navigator.clipboard?.read) {
    try {
      const items = await navigator.clipboard.read();
      const entry = items.find(item => item.types.includes("text/html") && item.types.includes("text/plain"));
      if (entry) return { text: await (await entry.getType("text/plain")).text(), html: await (await entry.getType("text/html")).text() };
    } catch { /* Try the browser's text-only clipboard permission. */ }
  }
  return { text: await navigator.clipboard.readText(), html: "" };
}

// React Markdown inserts whitespace between blocks. Match the actual selected
// occurrence to editor positions even when other paragraphs contain identical text.
function markdownReplacement(source: string, rendered: string, start: number, end: number) {
  const doc = parseRichMarkdown(source);
  let plain = "";
  const positions: number[] = [];
  doc.descendants((child, pos) => {
    if (!child.isText) return;
    plain += child.text;
    for (let i = 0; i < child.nodeSize; i++) positions.push(pos + i);
  });
  if (plain.replace(/\s/g, "") !== rendered.replace(/\s/g, "")) return;
  const nonSpaces: number[] = [];
  for (let i = 0; i < plain.length; i++) if (/\S/.test(plain[i])) nonSpaces.push(i);
  const offset = (at: number) => {
    const prefix = rendered.slice(0, at);
    const count = prefix.replace(/\s/g, "").length;
    const left = count ? nonSpaces[count - 1] + 1 : 0;
    const right = nonSpaces[count] ?? plain.length;
    return at === rendered.length || /\S/.test(rendered[at]) ? right : Math.min(right, left + prefix.length - prefix.trimEnd().length);
  };
  const from = positions[offset(start)], last = positions[offset(end) - 1];
  if (from === undefined || last === undefined || from > last) return;
  const selection = TextSelection.create(doc, from, last + 1);
  return (text: string, rich?: RichDocument | null) => {
    const { tr } = EditorState.create({ doc, selection });
    if (rich) tr.replaceSelection(Slice.maxOpen(rich.content));
    else if (!text) tr.deleteSelection();
    else if (!/[\r\n]/.test(text) || selection.$from.parent.type.spec.code) tr.insertText(text);
    else {
      const lines = text.split(/\r\n?|\n/).map(line => richMarkdownSchema.nodes.paragraph.create(null, line ? richMarkdownSchema.text(line) : undefined));
      tr.replaceSelection(Slice.maxOpen(richMarkdownSchema.node("doc", null, lines).content));
    }
    return serializeRichMarkdown(tr.doc);
  };
}

export function captureReaderClipboard(node: CanvasNode, area: HTMLElement, selection: CanvasTextSelection): ReaderClipboard {
  const editor = document.activeElement;
  if (editor instanceof HTMLTextAreaElement && area.contains(editor) && editor.matches(".canvas-reading-content-editor")) {
    const source = editor.value, start = editor.selectionStart, end = editor.selectionEnd;
    return { nodeId: node.id, text: source.slice(start, end), replace: (current, text) =>
      current.content === source ? { content: source.slice(0, start) + text + source.slice(end) } : null };
  }
  const native = window.getSelection();
  const value: ReaderClipboard = { nodeId: node.id, text: native?.toString() || selection.fullText };
  if (!native?.rangeCount || selection.image) return value;
  const range = native.getRangeAt(0);
  if (!area.contains(range.commonAncestorContainer)) return value;
  value.html = selectedCardHtml(node, range);
  const title = selection.field === "title";
  const origin = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement;
  const richEditor = origin?.closest(".ProseMirror");
  const root = richEditor ?? area.querySelector(title ? "[data-annotation-title]" : "[data-canvas-selection-content]");
  if (!root?.contains(range.commonAncestorContainer)) return value;
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-reader-from]")).filter(block => range.intersectsNode(block));
  if (!title && !richEditor && !blocks.length) return value;
  const original = title ? node.title : node.content;
  const styledTitle = title ? formattedTitle(node) : undefined;
  const source = styledTitle ?? original;
  const from = blocks.length ? Number(blocks[0].dataset.readerFrom) : 0;
  const to = blocks.length ? Number(blocks[blocks.length - 1].dataset.readerTo) : source.length;
  const full = document.createRange();
  if (blocks.length) { full.setStartBefore(blocks[0]); full.setEndAfter(blocks[blocks.length - 1]); }
  else full.selectNodeContents(root);
  const rendered = canvasSelectionText(full.cloneContents());
  const offset = (container: Node, index: number) => {
    const side = full.comparePoint(container, index);
    if (side < 0) return 0;
    if (side > 0) return rendered.length;
    const prefix = full.cloneRange();
    prefix.setEnd(container, index);
    return canvasSelectionText(prefix.cloneContents()).length;
  };
  const start = offset(range.startContainer, range.startOffset), end = offset(range.endContainer, range.endOffset);
  const block = source.slice(from, to);
  // A plain title can contain Markdown punctuation literally. Its reader trims
  // outer whitespace, so include that original offset when replacing the text.
  const leading = title && !styledTitle && block !== rendered ? block.length - block.trimStart().length : 0;
  const direct = block === rendered || (title && !styledTitle && block.trim() === rendered);
  let replace = markdownReplacement(block, rendered, start, end);
  if (!replace && !title && source !== block) {
    const definitions = fromMarkdown(source).children.filter(child => child.type === "definition")
      .map(child => source.slice(child.position!.start.offset, child.position!.end.offset));
    if (definitions.length) replace = markdownReplacement([block, ...definitions].join("\n\n"), rendered, start, end);
  }
  if ((!direct && !replace) || end <= start) return value;
  const replaceSelection = replace;
  value.replace = (current, text, rich) => {
    if ((title ? current.title : current.content) !== original || (title && formattedTitle(current) !== styledTitle)) return null;
    const replacement = title ? text.replace(/[\r\n]+/g, " ") : text;
    const updated = direct && (!rich || title && !styledTitle || !replaceSelection)
      ? block.slice(0, leading + start) + replacement + block.slice(leading + end)
      : replaceSelection!(replacement, title ? null : rich);
    const markdown = source.slice(0, from) + updated + source.slice(to);
    if (!title) return { content: markdown };
    if (!styledTitle) return { title: markdown };
    const doc = parseRichMarkdown(markdown);
    const plain = doc.textBetween(0, doc.content.size, " ").trim();
    return { title: plain, media: withPresentation(current, { formattedTitle: { text: plain, markdown } }).media };
  };
  return value;
}
