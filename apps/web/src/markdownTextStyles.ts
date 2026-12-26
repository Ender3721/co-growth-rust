// A deliberately small Markdown extension. Never enable arbitrary raw HTML.
import { markdownBlockCss, parseMarkdownBlockMetadata } from "./markdownBlockStyles";
export const markdownBlankLine = "&nbsp;";
export const markdownBreakTag = /^<br\s*\/?>$/i;
export const markdownFontSize = (value: unknown): number | null => {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d+)?(?:px)?$/.test(text)) return null;
  const size = Number(text.replace(/px$/, ""));
  return Number.isFinite(size) && size >= 8 && size <= 96 ? size : null;
};

export function markdownColor(value: unknown): string | null {
  const text = String(value ?? "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{3}$/.test(text)) return "#" + text.slice(1).split("").map(c => c + c).join("");
  // Browsers normalize pasted DOM colors to rgb(); emit one safe canonical form.
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(text);
  return rgb && rgb.slice(1).every(n => Number(n) <= 255) ? "#" + rgb.slice(1).map(n => Number(n).toString(16).padStart(2, "0")).join("") : null;
}
type MarkdownStyle = { name: "span" | "u" | "strong"; close?: boolean; size?: number; color?: string; background?: string };
export function markdownStyleTag(value: string): MarkdownStyle | null {
  if (/^<strong>$/i.test(value)) return { name: "strong" };
  if (/^<\/strong>$/i.test(value)) return { name: "strong", close: true };
  if (/^<\/span\s*>$/i.test(value)) return { name: "span", close: true };
  if (/^<u\s*>$/i.test(value)) return { name: "u" };
  if (/^<\/u\s*>$/i.test(value)) return { name: "u", close: true };
  const match = /^<span\s+style\s*=\s*["']\s*(font-size|color|background-color)\s*:\s*([^"'<>;]+?)\s*;?\s*["']\s*>$/i.exec(value);
  if (!match) return null;
  if (match[1].toLowerCase() === "font-size") {
    const size = /px$/i.test(match[2]) && markdownFontSize(match[2].toLowerCase());
    return size ? { name: "span", size } : null;
  }
  const color = markdownColor(match[2]);
  return color ? { name: "span", ...(match[1].toLowerCase() === "color" ? { color } : { background: color }) } : null;
}
export const markdownStyleCss = (style: MarkdownStyle) => style.size ? `font-size: ${style.size}px` : style.color ? `color: ${style.color}` : style.background ? `background-color: ${style.background}` : "";

type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[]; data?: Record<string, unknown> };
export function remarkTextStyles() {
  return (tree: MarkdownNode) => {
    function visit(parent: MarkdownNode) {
      if (!parent.children) return;
      const source = parent.children, result: MarkdownNode[] = [];
      for (let i = 0; i < source.length; i++) {
        const node = source[i];
        if (node.type === "html" && markdownBreakTag.test(node.value || "")) {
          result.push({ ...node, type: "break" }); continue;
        }
        const block = node.type === "html" && parseMarkdownBlockMetadata(node.value || "");
        const following = source[i + 1];
        if (block && following && ["paragraph", "heading"].includes(following.type)) {
          following.data = {...following.data, hProperties: {style: markdownBlockCss(block), "data-cg-block": node.value}};
          visit(following); result.push(following); i++; continue;
        }
        const tag = node.type === "html" ? markdownStyleTag(node.value || "") : null;
        if (tag && !tag.close) {
          let depth = 1, end = i + 1;
          for (; end < source.length; end++) {
            const other = source[end].type === "html" ? markdownStyleTag(source[end].value || "") : null;
            if (other?.name === tag.name && (depth += other.close ? -1 : 1) === 0) break;
          }
          if (depth === 0) {
            const wrapped: MarkdownNode = { type: "cgTextStyle", children: source.slice(i + 1, end),
              data: { hName: tag.name, hProperties: markdownStyleCss(tag) ? { style: markdownStyleCss(tag) } : {} } };
            visit(wrapped); result.push(wrapped); i = end; continue;
          }
        }
        visit(node); result.push(node);
      }
      parent.children = result;
    }
    visit(tree);
  };
}
