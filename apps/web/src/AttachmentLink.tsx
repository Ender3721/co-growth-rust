import { t, useUiLanguage } from "./i18n";
import React, { useEffect, useState, type ReactNode } from "react";
import type { CanvasMedia } from "./types";
import { attachmentBlob, parseAttachmentLink } from "./attachments";
import { safeImageUrl } from "./inlineImages";

export function AttachmentLink({ item, children, inline = false }: { item: CanvasMedia; children?: ReactNode; inline?: boolean }) {
  useUiLanguage();
  const remote = /^https?:\/\//i.test(item.url) ? parseAttachmentLink(item.url)?.url || "" : "";
  const [object, setObject] = useState<{ source: string; url: string } | null>(null);
  useEffect(() => {
    if (!item.url.startsWith("data:")) return;
    try {
      const url = URL.createObjectURL(attachmentBlob(item.url));
      setObject({ source: item.url, url });
      return () => URL.revokeObjectURL(url);
    } catch { setObject(null); }
  }, [item.url]);
  const url = remote || (object?.source === item.url ? object.url : "");
  const mime = item.url.startsWith("data:") ? item.url.slice(5, item.url.indexOf(",")).split(";")[0] : item.mimeType || "";
  // Download active/unknown uploaded files; ordinary website URLs always open as websites.
  const download = item.url.startsWith("data:") && (item.kind === "file" ||
    !/^(?:image\/(?:png|jpeg|gif|webp|bmp|avif)|application\/pdf|audio\/[^;]+|video\/[^;]+|text\/plain)$/i.test(mime));
  return <a className={(inline ? "inline-attachment-link" : item.sketch ? "media-sketch-preview" : "media-chip") + " nodrag nopan"}
    href={url || undefined} target="_blank" rel="noopener noreferrer" title={item.title}
    download={download ? item.fileName || item.title : undefined} aria-disabled={!url}
    onClick={event => { event.stopPropagation(); if (!url) event.preventDefault(); }}
    onPointerDown={event => event.stopPropagation()}>
    {inline ? children || item.title : <>
      {item.kind === "image" && safeImageUrl(item.url) ? <img src={url || undefined} alt="" /> : <span>{item.kind === "link" ? t("网页") : item.kind.toUpperCase()}</span>}
      <strong>{item.title}</strong>{!url && <span>{t("附件不可用")}</span>}
    </>}
  </a>;
}

