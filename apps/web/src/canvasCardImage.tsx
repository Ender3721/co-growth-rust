import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { toBlob } from "html-to-image";
import { conciseOf } from "./canvasPresentation";
import { formattedTitle } from "./CanvasFormattedTitle";
import { MarkdownContent } from "./MarkdownContent";
import { safeImageUrl } from "./inlineImages";
import { t } from "./i18n";
import type { CanvasNode } from "./types";
import type { CSSProperties } from "react";
import "./canvasCardImage.css";
import { canvasClipboardHtml, canvasClipboardText, type CanvasClipboard } from "./canvasClipboard";

export type CanvasCardImageEntry = { node: CanvasNode; compact?: boolean; label: string; color: string; tint: string };
function ExportCard({ entry }: { entry: CanvasCardImageEntry }) {
  const { node, label, color, tint } = entry;
  const concise = conciseOf(node);
  if (concise) return <article className="canvas-card-image-annotation" style={{width:concise.width}}>{concise.summary}</article>;
  const text = node.content;
  const titleMarkdown = formattedTitle(node);
  const unused = (node.media || []).filter(item => !text.includes("attachment:" + encodeURIComponent(item.id)) && !text.includes(item.url));
  return <article className={`canvas-node-card canvas-card-image-card${entry.compact ? " reading-compact" : ""}`} style={{width:Math.max(320,Math.min(1200,node.width || 330)),"--node-color":color,"--node-tint":tint} as CSSProperties}>
    {!entry.compact && <header><span className="node-kind">{label}</span></header>}
    <div className="node-card-body"><h3>{titleMarkdown ? <MarkdownContent content={titleMarkdown}/> : node.title}</h3>{!entry.compact && node.subtitle && <div className="node-subtitle-static">{node.subtitle}</div>}
      <div className="node-main-content"><div className="node-content locked"><MarkdownContent content={node.content} media={node.media} htmlPreviewMode="placeholder"/></div></div>
      {!entry.compact && unused.map(item => item.kind === "image" && safeImageUrl(item.url) ? <figure key={item.id}><img src={item.url} alt={item.title}/><figcaption>{item.title}</figcaption></figure> : <div className="canvas-card-image-attachment" key={item.id}>{item.title}</div>)}
    </div>
  </article>;
}
function blobUrl(blob: Blob): Promise<string> {
  return new Promise((resolve,reject) => { const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob); });
}
async function prepareImages(sheet: HTMLElement) {
  await Promise.all(Array.from(sheet.querySelectorAll("img")).map(async image => {
    image.loading="eager";
    const source=image.src;
    try {
      if (!source.startsWith("data:")) {
        const controller=new AbortController(), timer=window.setTimeout(()=>controller.abort(),15000);
        try {
          const response=await fetch(source,{signal:controller.signal,credentials:"same-origin"});
          if(!response.ok)throw new Error("image_unavailable");
          image.src=await blobUrl(await response.blob());
        } finally { clearTimeout(timer); }
      }
      await image.decode();
      if(!image.naturalWidth)throw new Error("image_unavailable");
    } catch { throw new Error(t("卡片中的图片未能加载，请重试后再复制。")); }
  }));
}
export async function renderCanvasCardImage(entries: CanvasCardImageEntry[]): Promise<Blob> {
  const host=document.createElement("div");
  host.className="canvas-card-image-host";host.setAttribute("aria-hidden","true");
  document.body.appendChild(host);
  const root=createRoot(host);
  try {
    flushSync(()=>root.render(<div className="canvas-card-image-sheet">{entries.map(entry=><ExportCard key={entry.node.id} entry={entry}/>)}</div>));
    const sheet=host.firstElementChild as HTMLElement;
    await Promise.all([document.fonts.ready,prepareImages(sheet)]);
    const width=Math.ceil(sheet.getBoundingClientRect().width),height=Math.ceil(sheet.getBoundingClientRect().height);
    const pixelRatio=Math.min(2,16384/Math.max(width,height),Math.sqrt(24000000/(width*height)));
    if(pixelRatio<0.75)throw new Error(t("选中内容过长，请减少卡片数量或分段复制。"));
    const blob=await toBlob(sheet,{width,height,pixelRatio,skipFonts:true,includeQueryParams:true,backgroundColor:getComputedStyle(sheet).backgroundColor});
    if(!blob || !blob.size)throw new Error(t("卡片图片生成失败，请重试。"));
    return blob;
  } finally {root.unmount();host.remove();}
}
/** Start the native write in the user's gesture; rendering resolves the item's PNG promise later. */
export function writeCanvasCardImage(entries: CanvasCardImageEntry[]): Promise<void> {
  if(!window.isSecureContext || !navigator.clipboard?.write || typeof ClipboardItem==="undefined") return Promise.reject(new Error(t("当前浏览器不能复制图片，请使用本机地址或 HTTPS，并允许剪贴板权限。")));
  const image=renderCanvasCardImage(entries);
  void image.catch(()=>undefined);
  try {
    return navigator.clipboard.write([new ClipboardItem({"image/png":image})]).catch(async error => {
      // Report a rendering error before a browser's generic promise-data rejection.
      try {await image;} catch(renderError){throw renderError;}
      if(error instanceof DOMException && (error.name==="NotAllowedError" || error.name==="SecurityError"))throw new Error(t("未能写入图片剪贴板，请允许剪贴板权限后重试。"));
      throw new Error(t("图片复制失败，请重试。"));
    });
  } catch { return image.then(()=>{throw new Error(t("图片复制失败，请重试。"));}); }
}

export async function writeCanvasCards(entries: CanvasCardImageEntry[], value: CanvasClipboard): Promise<boolean> {
  if (!window.isSecureContext || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error(t("当前浏览器不能复制卡片，请使用本机地址或 HTTPS，并允许剪贴板权限。"));
  }
  const image = renderCanvasCardImage(entries);
  const html = image.then(blobUrl).then(url => new Blob([canvasClipboardHtml(value, url)], { type: "text/html" }));
  void image.catch(() => undefined); void html.catch(() => undefined);
  const text = new Blob([canvasClipboardText(value)], { type: "text/plain" });
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image, "text/html": html, "text/plain": text })]);
    return true;
  } catch (error) {
    // Very tall cards may exceed image export limits; their editable data still copies.
    let renderFailed = false;
    try { await image; } catch { renderFailed = true; }
    if (!renderFailed) throw new Error(t("未能写入卡片剪贴板，请允许剪贴板权限后重试。"));
    try { await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([canvasClipboardHtml(value)], { type: "text/html" }), "text/plain": text })]); }
    catch { throw new Error(t("未能写入卡片剪贴板，请允许剪贴板权限后重试。")); }
    return false;
  }
}
