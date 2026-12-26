/** Inert Markdown metadata for a paragraph/heading, never arbitrary HTML/CSS. */
export type MarkdownBlockStyle = { blockBackground: string | null; blockOpacity: number; blockAlign: "left" | "center" | "right" };
export const defaultBlockStyle: MarkdownBlockStyle = { blockBackground: null, blockOpacity: 1, blockAlign: "left" };
export function markdownBlockStyle(value: Partial<MarkdownBlockStyle>): MarkdownBlockStyle {
  return { blockBackground: /^#[0-9a-f]{6}$/i.test(value.blockBackground || "") ? value.blockBackground!.toLowerCase() : null,
    blockOpacity: typeof value.blockOpacity === "number" && Number.isFinite(value.blockOpacity) && value.blockOpacity >= 0 && value.blockOpacity <= 1 ? Math.round(value.blockOpacity * 100) / 100 : 1,
    blockAlign: value.blockAlign === "center" || value.blockAlign === "right" ? value.blockAlign : "left" };
}
export function markdownBlockMetadata(value: Partial<MarkdownBlockStyle>): string {
  const style = markdownBlockStyle(value);
  return style.blockBackground || style.blockOpacity !== 1 || style.blockAlign !== "left"
    ? `<!-- cg-block background=${style.blockBackground || "none"} opacity=${style.blockOpacity} align=${style.blockAlign} -->` : "";
}
export function parseMarkdownBlockMetadata(value: string): MarkdownBlockStyle | null {
  const match = /^<!-- cg-block background=(none|#[0-9a-f]{6}) opacity=(0(?:\.\d{1,2})?|1(?:\.0{1,2})?) align=(left|center|right) -->\s*$/i.exec(value);
  return match ? markdownBlockStyle({blockBackground: match[1] === "none" ? null : match[1], blockOpacity: Number(match[2]), blockAlign: match[3].toLowerCase() as MarkdownBlockStyle["blockAlign"]}) : null;
}
export function markdownBlockCss(value: Partial<MarkdownBlockStyle>): string {
  const style = markdownBlockStyle(value);
  return [style.blockBackground ? `background-color: ${style.blockBackground}` : "", style.blockOpacity !== 1 ? `opacity: ${style.blockOpacity}` : "", style.blockAlign !== "left" ? `text-align: ${style.blockAlign}` : ""].filter(Boolean).join("; ");
}
