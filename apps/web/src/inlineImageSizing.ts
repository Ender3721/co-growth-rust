// Display size belongs to this Markdown occurrence, never to the original file.
const widthToken = /(?:^|\s)cg-width=(\d{1,3})%(?=\s|$)/;
const layoutToken = /(?:^|\s)cg-layout=(left|right|center)(?=\s|$)/;
export type InlineImageLayout = "block" | "left" | "right" | "center";
export type InlineImageSource = { start: number; end: number; src: string; alt: string; title: string };

export function inlineImageWidth(title = ""): number | undefined {
  const width = Number(widthToken.exec(title)?.[1]);
  return width >= 10 && width <= 100 ? width : undefined;
}
export const inlineImageLayout = (title = ""): InlineImageLayout => layoutToken.exec(title)?.[1] as InlineImageLayout || "block";
export function inlineImageTitle(title: string, changes: { width?: number; layout?: InlineImageLayout }): string {
  if ("width" in changes) title = [title.replace(widthToken, "").trim(), changes.width === undefined ? "" : `cg-width=${changes.width}%`].filter(Boolean).join(" ");
  if ("layout" in changes) title = [title.replace(layoutToken, "").trim(), !changes.layout || changes.layout === "block" ? "" : `cg-layout=${changes.layout}`].filter(Boolean).join(" ");
  return title;
}

export function resizeInlineImage(content: string, image: InlineImageSource, width?: number): string {
  if (width !== undefined && (!Number.isInteger(width) || width < 10 || width > 100)) return content;
  return updateInlineImage(content, image, inlineImageTitle(image.title, { width }));
}
export function arrangeInlineImage(content: string, image: InlineImageSource, layout: InlineImageLayout): string {
  if (!["block", "left", "right", "center"].includes(layout)) return content;
  return updateInlineImage(content, image, inlineImageTitle(image.title, { layout }));
}
function updateInlineImage(content: string, image: InlineImageSource, title: string): string {
  if (image.start < 0 || image.end > content.length || image.end <= image.start) return content;
  const alt = image.alt.replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ");
  const src = image.src.replace(/</g, "%3C").replace(/>/g, "%3E");
  const escapedTitle = title.replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ");
  const markdown = `![${alt}](<${src}>${title ? ` "${escapedTitle}"` : ""})`;
  return content.slice(0, image.start) + markdown + content.slice(image.end);
}
