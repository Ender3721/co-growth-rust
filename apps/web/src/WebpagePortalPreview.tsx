import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Maximize2, RotateCcw, X } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import { canEmbedWebpage, webpagePortalUrl } from "./webpagePortal";
import "./webpagePortal.css";

function PortalViewport({ url, expanded = false, onExpand, onClose }: { url: string; expanded?: boolean; onExpand?: () => void; onClose?: () => void }) {
  const [revision, setRevision] = useState(0);
  const embeddable = canEmbedWebpage(url, window.location.href);
  return <section className={`webpage-portal nodrag nopan nowheel${expanded ? " expanded" : ""}`} data-webpage-portal="true"
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
    <header className="webpage-portal-toolbar">
      <span className="webpage-portal-host" title={url}>{new URL(url).host}</span>
      <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/>{t("打开原网页")}</a>
      {embeddable && <button type="button" title={t("刷新网页")} aria-label={t("刷新网页")} onClick={() => setRevision(value => value + 1)}><RotateCcw size={14}/></button>}
      {onExpand && <button type="button" title={t("放大网页")} aria-label={t("放大网页")} onClick={onExpand}><Maximize2 size={14}/></button>}
      {onClose && <button type="button" title={t("关闭")} aria-label={t("关闭")} onClick={onClose}><X size={16}/></button>}
    </header>
    <p className="webpage-portal-hint">{t("若网页空白、拒绝嵌入或无法登录，请打开原网页。")}</p>
    {embeddable ? <iframe key={`${url}:${revision}`} src={url} title={t("网页传送门：{0}", new URL(url).host)}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
      referrerPolicy="no-referrer" loading="lazy" allowFullScreen />
      : <p className="webpage-portal-unavailable">{t("此地址请通过“打开原网页”访问。")}</p>}
  </section>;
}

function ExpandedPortal({ url, onClose }: { url: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return createPortal(<dialog ref={dialog} className="webpage-portal-dialog" aria-label={t("网页传送门")} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <PortalViewport url={url} expanded onClose={onClose}/>
  </dialog>, document.body);
}

export function WebpagePortal({ source }: { source: string }) {
  useUiLanguage();
  const [expanded, setExpanded] = useState(false);
  const url = webpagePortalUrl(source);
  if (!url) return <p role="alert">{t("网页地址无效，请编辑卡片中的网址。")}</p>;
  return expanded ? <><div className="webpage-portal-placeholder">{t("网页已在放大窗口中打开")}</div><ExpandedPortal key={url} url={url} onClose={() => setExpanded(false)}/></>
    : <PortalViewport key={url} url={url} onExpand={() => setExpanded(true)}/>;
}
