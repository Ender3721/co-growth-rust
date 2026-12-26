import { t } from "./i18n";
import type { CanvasMedia } from "./types";
import { ATTACHMENT_PREFIX, imageMarkdown } from "./inlineImages";

export function attachmentMarkdown(item: CanvasMedia) {
  if (item.kind === "image") return imageMarkdown(item);
  const title = item.title.replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ");
  return "[" + title + "](" + ATTACHMENT_PREFIX + encodeURIComponent(item.id) + ")";
}
export function referencedAttachment(url: string, media: CanvasMedia[]) {
  if (!url.startsWith(ATTACHMENT_PREFIX)) return undefined;
  try { return media.find(item => item.id === decodeURIComponent(url.slice(ATTACHMENT_PREFIX.length))); }
  catch { return undefined; }
}
export function parseAttachmentLink(value: string): { url: string; title: string } | null {
  const text = value.trim();
  const markdown = /^\[([^\]\n]+)\]\((\S+)\)$/.exec(text);
  let raw = (markdown?.[2] || text).replace(/^<([^<>]+)>$/, "$1");
  if (!raw || /[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw.startsWith("//")) raw = "https:" + raw;
  else if (!/^https?:\/\//i.test(raw)) {
    if (!/^(?:localhost(?::\d+)?|[\p{L}\d-]+(?:\.[\p{L}\d-]+)+(?::\d+)?)(?:[/?#]|$)/u.test(raw)) return null;
    raw = "https://" + raw;
  }
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return { url: url.href, title: markdown?.[1] || url.hostname + (url.pathname === "/" ? "" : url.pathname) };
  } catch { return null; }
}
export function attachmentBlob(url: string): Blob {
  const match = /^data:([^,]*),(.*)$/s.exec(url);
  if (!match) throw new Error(t("附件数据无效"));
  const encoded = /;base64$/i.test(match[1]);
  const content = encoded ? atob(match[2]) : decodeURIComponent(match[2]);
  return new Blob([encoded ? Uint8Array.from(content, char => char.charCodeAt(0)) : content], {
    type: match[1].split(";")[0] || "application/octet-stream"
  });
}


export async function readAttachmentBlob(url: string) {
  if (url.startsWith("data:")) return attachmentBlob(url);
  if (!/^https?:\/\//i.test(url)) throw new Error(t("附件数据无效"));
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(t("附件不可用"));
  return response.blob();
}
