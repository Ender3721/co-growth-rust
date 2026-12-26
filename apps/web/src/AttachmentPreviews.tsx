import { useEffect, useState } from "react";
import type { CanvasMedia } from "./types";
import { attachmentBlob, attachmentMarkdown, parseAttachmentLink } from "./attachments";
import { MarkdownContent } from "./MarkdownContent";
import "./attachments.css";

/** Preview follows the attachment kind, independently of the card's type. */
export function AttachmentPreviews({ media = [], content = "", images = true, files = true }: {
  media?: CanvasMedia[]; content?: string; images?: boolean; files?: boolean;
}) {
  return <>{media.filter(item => !item.canvasObject && !item.canvasAnnotations && !item.canvasPresentation && !item.sketch).map(item =>
    item.kind === "image" ? images && !content.includes("attachment:" + encodeURIComponent(item.id)) && <MarkdownContent key={item.id} content={attachmentMarkdown(item)} media={[item]}/>
      : files && ["pdf", "audio", "video"].includes(item.kind) && <FilePreview key={item.id} item={item}/>)}</>;
}

function FilePreview({ item }: { item: CanvasMedia }) {
  const [open, setOpen] = useState(false), [object, setObject] = useState<{ source: string; url: string } | null>(null);
  const expectedMime = item.kind === "pdf" ? /^application\/pdf$/i : item.kind === "audio" ? /^audio\/[\w.+-]+$/i : /^video\/[\w.+-]+$/i;
  const mime = item.url.startsWith("data:") ? item.url.slice(5, item.url.indexOf(",")).split(";")[0] : item.mimeType || "";
  const valid = expectedMime.test(mime);
  useEffect(() => {
    if (!open || !valid || !item.url.startsWith("data:")) return;
    try {
      const url = URL.createObjectURL(attachmentBlob(item.url)); setObject({ source: item.url, url });
      return () => URL.revokeObjectURL(url);
    } catch { setObject(null); }
  }, [open, valid, item.url]);
  const url = item.url.startsWith("data:") ? object?.source === item.url ? object.url : "" : parseAttachmentLink(item.url)?.url || "";
  if (!valid) return null;
  return <details className="attachment-preview nodrag nopan nowheel" onToggle={event => setOpen(event.currentTarget.open)} onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
    <summary>预览 {item.title}</summary>
    {open && url && (item.kind === "pdf" ? <iframe src={url} title={item.title}/>
      : item.kind === "audio" ? <audio controls preload="metadata" src={url}/>
      : <video controls preload="metadata" src={url}/>)}
  </details>;
}
