import { t } from "./i18n";
import type { CanvasMedia } from "./types";

export const IMAGE_FILE_LIMIT = 12 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif";
const imageMime = /^image\/(png|jpeg|gif|webp|bmp|avif)$/i;
export const ATTACHMENT_PREFIX = "attachment:";

export function safeImageUrl(url: string): string {
  return /^https?:\/\/[^\s]+$/i.test(url) || /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[a-z0-9+/=\r\n]+$/i.test(url) ? url : "";
}
export function imageMarkdown(item: CanvasMedia): string {
  const alt = item.title.replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ");
  return "![" + alt + "](" + ATTACHMENT_PREFIX + encodeURIComponent(item.id) + ")";
}
export function insertImageMarkdown(value: string, start: number, end: number, media: CanvasMedia[]) {
  const before = value.slice(0, start), after = value.slice(end);
  const insertion = (before && !before.endsWith("\n\n") ? "\n\n" : "") + media.map(imageMarkdown).join("\n\n") + "\n\n";
  return { value: before + insertion + after, cursor: before.length + insertion.length };
}
export function clipboardImages(data: DataTransfer): File[] {
  const items = Array.from(data.items || []).filter(item => item.kind === "file" && item.type.startsWith("image/"));
  if (items.length) return items.map(item => item.getAsFile()).filter((file): file is File => Boolean(file));
  return Array.from(data.files || []).filter(file => file.type.startsWith("image/"));
}
export function clipboardImageReferences(data: DataTransfer): CanvasMedia[] {
  const html=data.getData("text/html");if(!html)return [];
  const document=new DOMParser().parseFromString(html,"text/html"),seen=new Set<string>();
  return [...document.querySelectorAll("img[src]")].flatMap(image=>{
    const url=safeImageUrl(image.getAttribute("src")||"");
    if(!url||seen.has(url)||url.length>Math.ceil(IMAGE_FILE_LIMIT*4/3)+100)return [];
    seen.add(url);
    return [{id:crypto.randomUUID(),kind:"image" as const,title:image.getAttribute("alt")||t("剪贴板图片"),url,slot:"bottom" as const,createdAt:new Date().toISOString()}];
  });
}
export async function createImageAttachments(files: File[]): Promise<CanvasMedia[]> {
  for (const file of files) {
    if (!imageMime.test(file.type)) throw new Error(t("请选择 PNG、JPEG、GIF、WebP、BMP 或 AVIF 图片"));
    if (!file.size) throw new Error(t("图片不能为空"));
  }
  const { prepareCanvasFiles } = await import("./canvasFiles");
  return (await prepareCanvasFiles(files, false)).map(item => item.media);
}
