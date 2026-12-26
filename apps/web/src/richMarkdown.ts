import MarkdownIt from "markdown-it";
import { DOMParser as SchemaDOMParser, Fragment, Schema, Slice, type Node as DocumentNode, type NodeSpec, type MarkSpec } from "prosemirror-model";
import { schema as commonmarkSchema, defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer } from "prosemirror-markdown";
import { markdownBlankLine, markdownBreakTag, markdownColor, markdownFontSize, markdownStyleTag } from "./markdownTextStyles";
import { safeImageUrl, ATTACHMENT_PREFIX } from "./inlineImages";
import { defaultBlockStyle, markdownBlockCss, markdownBlockMetadata, parseMarkdownBlockMetadata } from "./markdownBlockStyles";

const safeLink = (url: string) => /^(?:https?:|mailto:|attachment:|#|\/[^/])/i.test(url) ? url : "";
const cell = (tag: "td" | "th"): NodeSpec => ({ content: "inline*", isolating: true,
  attrs: { align: { default: null } }, parseDOM: [{ tag, getAttrs: el => ({ align: /^(left|center|right)$/.test(el.style.textAlign) ? el.style.textAlign : null }) }],
  toDOM: node => [tag, node.attrs.align ? { style: `text-align: ${node.attrs.align}` } : {}, 0] });
let nodes = commonmarkSchema.spec.nodes.append({
  table: { content: "table_row+", group: "block", isolating: true, parseDOM: [{ tag: "table" }], toDOM: () => ["table", ["tbody", 0]] },
  table_row: { content: "(table_cell | table_header)+", parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] },
  table_cell: cell("td"), table_header: cell("th"),
  raw_block: { group: "block", atom: true, attrs: { raw: {} }, toDOM: node => ["pre", { class: "rich-raw-block" }, node.attrs.raw] },
  raw_inline: { group: "inline", inline: true, atom: true, attrs: { raw: {} }, toDOM: node => ["code", { class: "rich-raw-inline" }, node.attrs.raw] }
} satisfies Record<string, NodeSpec>);
for (const name of ["paragraph", "heading"]) {
  const original = nodes.get(name)!;
  nodes = nodes.update(name, { ...original, content: name === "heading" ? "(text | image | hard_break)*" : original.content,
    attrs: { ...original.attrs, ...Object.fromEntries(Object.entries(defaultBlockStyle).map(([key, value]) => [key, {default: value}])) },
    parseDOM: (original.parseDOM || []).map(rule => ({...rule, getAttrs: el => {
      const attrs = rule.getAttrs ? rule.getAttrs(el) : rule.attrs || {};
      if (attrs === false) return false;
      return {...attrs, ...(typeof el !== "string" ? parseMarkdownBlockMetadata(el.getAttribute("data-cg-block") || "") : null)};
    }})),
    toDOM: node => [name === "heading" ? `h${node.attrs.level}` : "p", {style: markdownBlockCss(node.attrs), "data-cg-block": markdownBlockMetadata(node.attrs) || undefined}, 0] });
}
nodes = nodes.update("image", { ...nodes.get("image"), toDOM: node => ["img", { ...node.attrs, src: safeImageUrl(node.attrs.src) || "", "data-markdown-src": node.attrs.src }],
  parseDOM: [{ tag: "img[src]", getAttrs: el => {
    const src = el.getAttribute("data-markdown-src") || el.getAttribute("src") || "";
    return safeImageUrl(src) || src.startsWith(ATTACHMENT_PREFIX) ? { src, alt: el.getAttribute("alt"), title: el.getAttribute("title") } : false;
  } }] });
nodes = nodes.update("list_item", { ...nodes.get("list_item"), attrs: { checked: { default: null } },
  parseDOM: [{ tag: "li", getAttrs: el => ({ checked: el.hasAttribute("data-checked") ? el.getAttribute("data-checked") === "true" : null }) }],
  toDOM: node => ["li", node.attrs.checked === null ? {} : { "data-checked": String(node.attrs.checked), class: "rich-task-item" }, 0] });
let marks = commonmarkSchema.spec.marks.addBefore("code", "font_size", {
  attrs: { size: {} }, parseDOM: [{ style: "font-size", getAttrs: value => { const size = markdownFontSize(value); return size ? { size } : false; } }],
  toDOM: mark => ["span", { style: `font-size: ${mark.attrs.size}px` }, 0]
}).addBefore("code", "strike", { parseDOM: [{ tag: "s" }, { tag: "del" }], toDOM: () => ["del", 0] })
  .addBefore("code", "underline", { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] });
for (const [name, property] of [["text_color", "color"], ["text_background", "background-color"]]) {
  marks = marks.addBefore("code", name, { attrs: { color: {} },
    parseDOM: [{ style: property, getAttrs: value => { const color = markdownColor(value); return color ? { color } : false; } },
      ...(name === "text_background" ? [{ tag: "mark", getAttrs: (el: HTMLElement) => ({ color: markdownColor(el.style.backgroundColor) || "#ffe58a" }) }] : [])],
    toDOM: mark => ["span", { style: `${property}: ${markdownColor(mark.attrs.color) || "inherit"}` }, 0] });
}
marks = marks.update("link", { ...marks.get("link"), toDOM: mark => ["a", { ...mark.attrs, href: safeLink(mark.attrs.href), rel: "noopener noreferrer" }, 0],
  parseDOM: [{ tag: "a[href]", getAttrs: el => { const href = safeLink(el.getAttribute("href") || ""); return href ? { href, title: el.getAttribute("title") } : false; } }] } as MarkSpec);
export const richMarkdownSchema = new Schema({ nodes, marks });

const tokenizer = new MarkdownIt("default", { html: true, linkify: false, typographer: false });
const validate = tokenizer.validateLink;
tokenizer.validateLink = url => url.startsWith(ATTACHMENT_PREFIX) || validate(url);
tokenizer.core.ruler.after("block", "cg_block_styles", state => {
  for (let index = state.tokens.length - 2; index >= 0; index--) {
    const token = state.tokens[index], next = state.tokens[index + 1];
    const style = token.type === "html_block" && parseMarkdownBlockMetadata(token.content);
    if (!style || !["paragraph_open", "heading_open"].includes(next.type)) continue;
    next.attrSet("cg-block", markdownBlockMetadata(style)); state.tokens.splice(index, 1);
  }
});
tokenizer.core.ruler.after("inline", "cg_text_styles", state => {
  const lists: typeof state.tokens = [];
  for (const token of state.tokens) {
    if (token.type === "list_item_open") lists.push(token);
    if (token.type === "list_item_close") lists.pop();
    if (!token.children) continue;
    const first = token.children[0], match = first?.type === "text" && /^\[([ xX])\] /.exec(first.content);
    if (match && lists.length) { lists[lists.length - 1].attrSet("checked", match[1] === " " ? "false" : "true"); first.content = first.content.slice(4); }
    const stack: Array<{ name: string; mark: string }> = [];
    for (const child of token.children) {
      if (child.type !== "html_inline") continue;
      if (markdownBreakTag.test(child.content)) { child.type = "hardbreak"; continue; }
      const tag = markdownStyleTag(child.content);
      if (!tag || tag.close && stack[stack.length - 1]?.name !== tag.name) continue;
      // Only a matching pair becomes a style. Unknown HTML remains inert source.
      if (!tag.close && !token.children.slice(token.children.indexOf(child) + 1).some(t => t.type === "html_inline" && markdownStyleTag(t.content)?.close && markdownStyleTag(t.content)?.name === tag.name)) continue;
      const mark = tag.close ? stack[stack.length - 1].mark : tag.name === "strong" ? "strong" : tag.name === "u" ? "underline" : tag.color ? "text_color" : tag.background ? "text_background" : "font_size";
      child.type = mark + (tag.close ? "_close" : "_open");
      child.nesting = tag.close ? -1 : 1;
      if (tag.size) child.attrSet("size", String(tag.size));
      if (tag.color || tag.background) child.attrSet("color", tag.color || tag.background!);
      if (tag.close) stack.pop(); else stack.push({ name: tag.name, mark });
    }
    // The entity gives an intentionally empty line height in Markdown readers.
    // Restore the editor's empty line without putting a space under the cursor.
    const last = token.children[token.children.length - 1], previous = token.children[token.children.length - 2];
    if (last?.type === "text_special" && last.markup === markdownBlankLine &&
        (!previous || previous.type === "hardbreak" || (previous.type === "text" && !previous.content))) token.children.pop();
  }
});
export const richMarkdownParser = new MarkdownParser(richMarkdownSchema, tokenizer, {
  ...defaultMarkdownParser.tokens,
  softbreak: { node: "hard_break" },
  paragraph: { block: "paragraph", getAttrs: token => parseMarkdownBlockMetadata(token.attrGet("cg-block") || "") || defaultBlockStyle },
  heading: { block: "heading", getAttrs: token => ({level: Number(token.tag.slice(1)), ...(parseMarkdownBlockMetadata(token.attrGet("cg-block") || "") || defaultBlockStyle)}) },
  list_item: { block: "list_item", getAttrs: token => ({ checked: token.attrGet("checked") === null ? null : token.attrGet("checked") === "true" }) },
  table: { block: "table" }, thead: { ignore: true }, tbody: { ignore: true }, tr: { block: "table_row" },
  th: { block: "table_header", getAttrs: token => ({ align: token.attrGet("style")?.replace("text-align:", "") || null }) },
  td: { block: "table_cell", getAttrs: token => ({ align: token.attrGet("style")?.replace("text-align:", "") || null }) },
  s: { mark: "strike" }, underline: { mark: "underline" }, font_size: { mark: "font_size", getAttrs: token => ({ size: Number(token.attrGet("size")) }) },
  text_color: { mark: "text_color", getAttrs: token => ({ color: token.attrGet("color") }) },
  text_background: { mark: "text_background", getAttrs: token => ({ color: token.attrGet("color") }) },
  html_inline: { node: "raw_inline", getAttrs: token => ({ raw: token.content }) },
  html_block: { node: "raw_block", getAttrs: token => ({ raw: token.content }) }
});
// CommonMark cannot close ** after punctuation immediately followed by a word
// (e.g. “公司。**研发”). Use the existing safe inline-tag path for that run.
function strongDelimiter(parent: DocumentNode, index: number, open: boolean) {
  let first = open ? index : index - 1, last = first;
  const strong = richMarkdownSchema.marks.strong;
  while (first > 0 && strong.isInSet(parent.child(first - 1).marks)) first--;
  while (last + 1 < parent.childCount && strong.isInSet(parent.child(last + 1).marks)) last++;
  const before = parent.maybeChild(first - 1)?.textContent || "", after = parent.maybeChild(last + 1)?.textContent || "";
  const ambiguous = /[^\s\p{P}\p{S}]$/u.test(before) && /^[\p{P}\p{S}]/u.test(parent.child(first).textContent)
    || /[\p{P}\p{S}]$/u.test(parent.child(last).textContent) && /^[^\s\p{P}\p{S}]/u.test(after);
  return ambiguous ? open ? "<strong>" : "</strong>" : "**";
}
export const richMarkdownSerializer: MarkdownSerializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  paragraph(state, node, parent) {
    const metadata = markdownBlockMetadata(node.attrs);
    if (metadata) state.write(metadata + "\n\n");
    if (node.childCount) state.renderInline(node);
    else if (metadata || parent.type.name !== "doc" || parent.childCount > 1) state.write(markdownBlankLine);
    state.closeBlock(node);
  },
  heading(state, node, parent, index) { const metadata = markdownBlockMetadata(node.attrs); if (metadata) state.write(metadata + "\n\n"); defaultMarkdownSerializer.nodes.heading(state, node, parent, index); },
  hard_break(state, _node, parent, index) {
    state.write(parent.type.name === "heading" ? "<br>" : "\\\n");
    if (index === parent.childCount - 1) state.write(markdownBlankLine);
  },
  list_item(state, node) { if (node.attrs.checked !== null) state.write(node.attrs.checked ? "[x] " : "[ ] "); state.renderContent(node); },
  raw_inline(state, node) { state.write(node.attrs.raw); },
  raw_block(state, node) { state.write(node.attrs.raw); state.closeBlock(node); },
  table(state, node) {
    node.forEach((row, _offset, index) => {
      const cells: string[] = [], separators: string[] = [];
      row.forEach(cellNode => {
        const doc = richMarkdownSchema.node("doc", null, richMarkdownSchema.node("paragraph", null, cellNode.content));
        cells.push(richMarkdownSerializer.serialize(doc).replace(/\\?\n/g, "<br>").replace(/(?<!\\)\|/g, "\\|"));
        separators.push(cellNode.attrs.align === "center" ? ":---:" : cellNode.attrs.align === "right" ? "---:" : cellNode.attrs.align === "left" ? ":---" : "---");
      });
      state.write("| " + cells.join(" | ") + " |\n");
      if (index === 0) state.write("| " + separators.join(" | ") + " |\n");
    });
    state.closeBlock(node);
  }
}, {
  ...defaultMarkdownSerializer.marks,
  strong: { ...defaultMarkdownSerializer.marks.strong,
    open: (_state, _mark, parent, index) => strongDelimiter(parent, index, true),
    close: (_state, _mark, parent, index) => strongDelimiter(parent, index, false) },
  strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
  underline: { open: "<u>", close: "</u>", mixable: true },
  font_size: { open: (_state, mark) => `<span style="font-size: ${mark.attrs.size}px">`, close: "</span>", mixable: true },
  text_color: { open: (_state, mark) => `<span style="color: ${markdownColor(mark.attrs.color) || "#000000"}">`, close: "</span>", mixable: true },
  text_background: { open: (_state, mark) => `<span style="background-color: ${markdownColor(mark.attrs.color) || "#ffffff"}">`, close: "</span>", mixable: true }
}, { escapeExtraCharacters: /&(?=nbsp;)|<(?=br\s*\/?>)/gi });
export const parseRichMarkdown = (value: string): DocumentNode => richMarkdownParser.parse(value);
export const serializeRichMarkdown = (doc: DocumentNode) => richMarkdownSerializer.serialize(doc);

// Clipboard producers often wrap raw Markdown in <pre>/<span>. Prefer its
// Markdown structure to that wrapper, while leaving ordinary rich HTML alone.
const structuredClipboardHtml = /\bdata-(?:cg-card-text|pm-slice)\s*=|<(?:ol|ul|h[1-6]|table|blockquote|strong|b|em|i|u|del|mark|a)\b[^>]*>/i;
export function markdownClipboardDocument(text: string, html = ""): DocumentNode | null {
  if (!text.trim() || structuredClipboardHtml.test(html)) return null;
  const doc = parseRichMarkdown(text);
  let formatted = false;
  doc.descendants(node => {
    if (node.marks.length || !["paragraph", "text", "hard_break", "raw_inline", "raw_block"].includes(node.type.name)) formatted = true;
  });
  return formatted ? doc : null;
}

export function richClipboardDocument(html: string, text: string): DocumentNode | null {
  if (!html || (!structuredClipboardHtml.test(html) && (!/\bstyle\s*=|<pre[\s>]/i.test(html) || markdownClipboardDocument(text)))) return null;
  const template = document.createElement("template");
  template.innerHTML = html;
  const doc = SchemaDOMParser.fromSchema(richMarkdownSchema).parse(template.content);
  if (!doc.textContent.trim()) return null;
  const restored = restoreClipboardLineBreaks(text, new Slice(doc.content, 0, 0));
  return restored ? doc.copy(restored.content) : doc;
}

// Some apps put the line breaks only in text/plain. Restore them in the
// matching HTML text while keeping its marks, paragraphs and inline objects.
export function restoreClipboardLineBreaks(text: string, slice: Slice): Slice | null {
  const lines = text.split(/\r\n?|\n/);
  if (lines.length === 1) return null;
  const compact = (value: string) => value.replace(/\s/g, "");
  if (compact(text) !== compact(slice.content.textBetween(0, slice.content.size))) return null;

  const breaks = new Map<number, number>();
  let offset = 0;
  for (const line of lines.slice(0, -1)) {
    offset += compact(line).length;
    breaks.set(offset, (breaks.get(offset) || 0) + 1);
  }
  let charactersRead = 0, changed = false;
  function restore(node: DocumentNode): DocumentNode {
    if (node.isLeaf || node.type.spec.code) {
      charactersRead += compact(node.textContent).length;
      return node;
    }
    if (!node.isTextblock) return node.copy(Fragment.fromArray(node.content.content.map(restore)));
    const parts: DocumentNode[] = [];
    let from = 0, previousEnd = -1;
    node.forEach((child, start) => {
      if (!child.isText) { previousEnd = -1; return; }
      for (const match of child.text!.matchAll(/\S/g)) {
        const position = start + match.index!;
        const count = breaks.get(charactersRead++);
        if (count && previousEnd >= 0) {
          node.content.cut(from, previousEnd).forEach(part => parts.push(part));
          for (let i = 0; i < count; i++) parts.push(richMarkdownSchema.nodes.hard_break.create());
          from = position;
        }
        previousEnd = position + 1;
      }
    });
    if (!parts.length) return node;
    node.content.cut(from).forEach(part => parts.push(part));
    changed = true;
    return node.copy(Fragment.fromArray(parts));
  }
  const content = slice.content.firstChild?.isInline
    ? restore(richMarkdownSchema.nodes.paragraph.create(null, slice.content)).content
    : Fragment.fromArray(slice.content.content.map(restore));
  return changed ? new Slice(content, slice.openStart, slice.openEnd) : null;
}
