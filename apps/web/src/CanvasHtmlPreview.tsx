import { useEffect, useState } from "react";
import { canvasHtmlSourceError } from "./canvasHtml";
import { t, useUiLanguage } from "./i18n";

const CSP = [
  "default-src 'none'", "script-src 'none'", "style-src 'unsafe-inline'", "img-src data:", "font-src data:",
  "connect-src 'none'", "media-src 'none'", "frame-src 'none'", "object-src 'none'", "worker-src 'none'",
  "base-uri 'none'", "form-action 'none'", "navigate-to 'none'"
].join("; ");
const forbiddenElements = new Set([
  "script", "iframe", "frame", "object", "embed", "applet", "base", "meta", "link", "form", "input", "button", "select", "textarea", "option", "template",
  "animate", "animatemotion", "animatetransform", "set"
]);
const urlAttributes = new Set(["href", "src", "srcset", "xlink:href", "action", "formaction", "poster", "data", "cite", "background", "ping", "srcdoc"]);
const forbiddenAttributes = new Set(["autofocus", "download", "target", "form", "formaction", "action", "integrity", "nonce", "contenteditable"]);
const rasterDataImage = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function safeEmbeddedUrl(element: Element, name: string, value: string) {
  const clean = value.trim();
  if ((name === "href" || name === "xlink:href") && clean.startsWith("#")) return true;
  const tag = element.localName.toLowerCase();
  return rasterDataImage.test(clean) && ((tag === "img" && name === "src") || (tag === "image" && (name === "href" || name === "xlink:href")));
}

export function buildCanvasHtmlDocument(source: string) {
  const error = canvasHtmlSourceError(source);
  if (error) throw new Error(error);
  const parsed = new DOMParser().parseFromString(source, "text/html");
  parsed.querySelectorAll("*").forEach(element => { if (forbiddenElements.has(element.localName.toLowerCase())) element.remove(); });
  parsed.querySelectorAll("*").forEach(element => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || forbiddenAttributes.has(name) || (urlAttributes.has(name) && !safeEmbeddedUrl(element, name, attribute.value))) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  const headStyles = [...parsed.head.querySelectorAll("style")].map(style => style.outerHTML).join("\n");
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    :root{color-scheme:light;font-family:Inter,"Noto Sans SC",system-ui,sans-serif}*{box-sizing:border-box}
    html,body{margin:0;min-height:100%;background:#fff;color:#19332a}body{padding:16px;overflow:auto}
    img,svg,canvas{max-width:100%;height:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:inherit}
  </style>${headStyles}</head><body>${parsed.body.innerHTML}</body></html>`;
}

export function CanvasHtmlPreview({ source, title, size = "card" }: { source: string; title?: string; size?: "card" | "reader" | "editor" }) {
  useUiLanguage();
  const [documentUrl, setDocumentUrl] = useState(""), [error, setError] = useState("");
  useEffect(() => {
    let url = "";
    try {
      const html = buildCanvasHtmlDocument(source);
      url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      setError(""); setDocumentUrl(url);
    } catch (cause) {
      setDocumentUrl(""); setError(cause instanceof Error ? cause.message : t("HTML 展示不可用"));
    }
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [source]);
  return <section className={`canvas-html-preview ${size} nodrag nopan nowheel`} data-canvas-html-preview="true"
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
    {error ? <p className="canvas-html-preview-error" role="alert">{error}</p> : documentUrl
      ? <iframe sandbox="" referrerPolicy="no-referrer" loading="lazy" src={documentUrl} title={title || t("HTML 展示")} />
      : <div className="canvas-html-preview-loading" role="status">{t("正在准备 HTML 展示…")}</div>}
  </section>;
}
