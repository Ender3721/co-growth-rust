import { memoryLink } from "./globalMemory";
import { ReferenceFeedbackLink } from "./ReferenceFeedback";
import { CanvasOcrImage } from "./CanvasOcrImage";
import { CanvasImageTextContext } from "./CanvasImageTextContext";
import { t, useUiLanguage } from "./i18n";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import React, { Children, memo, createContext, useContext, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components, defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkTextStyles } from "./markdownTextStyles";
import { AttachmentLink } from "./AttachmentLink";
import { referencedAttachment } from "./attachments";
import type { CanvasMedia } from "./types";
import { ATTACHMENT_PREFIX, safeImageUrl } from "./inlineImages";
import { inlineImageWidth, inlineImageLayout, type InlineImageSource, type InlineImageLayout } from "./inlineImageSizing";
import { CanvasHtmlPreview } from "./CanvasHtmlPreview";
import { WebpagePortal } from "./WebpagePortalPreview";
import { WebpagePortalIcon } from "./ConceptIcons";
import { webpagePortalUrl } from "./webpagePortal";
import "./inlineImageLayout.css";

export type HtmlPreviewMode = "live" | "placeholder" | "code";

type MarkdownContentProps = {
  content: string;
  media?: CanvasMedia[];
  className?: string;
  compact?: boolean;
  htmlPreviewMode?: HtmlPreviewMode;
  htmlPreviewSize?: "card" | "reader" | "editor";
  readerSourceBlocks?: boolean;
  onCreateWebpage?: (url: string, title: string) => void;
  onCreateCard?: (id: string, teamId?: string) => void;
  renderText?: (text: string) => ReactNode;
  onImageWidthChange?: (image: InlineImageSource, width?: number) => void;
  onImageLayoutChange?: (image: InlineImageSource, layout: InlineImageLayout) => void;
};

function decorateText(children: ReactNode, renderText?: (text: string) => ReactNode) {
  if (!renderText) return children;
  return Children.map(children, (child) => typeof child === "string" ? renderText(child) : child);
}

// Shared snapshots may contain third-party Markdown. Only render image
// bytes that came with the snapshot and keep embedded HTML as source.
export const SharedSnapshotOnly = createContext(false);
const MarkdownRenderContext = createContext<Pick<MarkdownContentProps, "media" | "renderText" | "onImageWidthChange" | "onImageLayoutChange" | "htmlPreviewMode" | "htmlPreviewSize" | "onCreateWebpage" | "onCreateCard">>({});
function useDecoratedText(children: ReactNode) { return decorateText(children, useContext(MarkdownRenderContext).renderText); }
const components: Components = {
    img: ({ src, alt, title, node }) => {
      const { media = [], onImageWidthChange, onImageLayoutChange } = useContext(MarkdownRenderContext);
      let url = src || "";
      if (url.startsWith(ATTACHMENT_PREFIX)) {
        let id = "";
        try { id = decodeURIComponent(url.slice(ATTACHMENT_PREFIX.length)); } catch { /* Invalid reference. */ }
        const item = media.find(item => item.id === id && item.kind === "image");
        url = item?.url || "";
      }
      url = useContext(SharedSnapshotOnly) && !/^data:image\//i.test(url) ? "" : safeImageUrl(url);
      const start = node?.position?.start.offset, end = node?.position?.end.offset;
      const resize = onImageWidthChange && start !== undefined && end !== undefined
        ? (width?: number) => onImageWidthChange({ start, end, src: src || "", alt: alt || "", title: title || "" }, width) : undefined;
      const arrange = onImageLayoutChange && start !== undefined && end !== undefined
        ? (layout: InlineImageLayout) => onImageLayoutChange({ start, end, src: src || "", alt: alt || "", title: title || "" }, layout) : undefined;
      return url ? <InlineImage key={url} src={url} alt={alt || t("图片附件")} title={title || ""} onResize={resize} onArrange={arrange} /> : <span className="inline-image-missing">{t("[图片附件不可用：")}{alt || t("图片")}]</span>;
    },
    a: ({ children, href, title, node: _node, ...props }) => {
      const { media = [], onCreateWebpage, onCreateCard } = useContext(MarkdownRenderContext);
      const decorated = useDecoratedText(children);
      if (href?.startsWith(ATTACHMENT_PREFIX)) {
        const item = referencedAttachment(href, media);
        return item ? <AttachmentLink item={item} inline>{decorated}</AttachmentLink>
          : <span className="inline-image-missing">{t("[附件不可用：")}{children}]</span>;
      }
      const internal=memoryLink(href);
      const referenceId=title?.match(/^cg-ref:([a-f0-9-]{36})$/)?.[1];
      const link=internal ? <a {...props} title={referenceId?undefined:title} href={href} onClick={event=>{event.preventDefault();window.dispatchEvent(new CustomEvent('cg-memory-link',{detail:internal}));}}>{decorated}</a>
        : <a {...props} title={referenceId?undefined:title} href={href} target="_blank" rel="noreferrer noopener">{decorated}</a>;
      const url = !internal && href ? webpagePortalUrl(href) : null;
      const cardPortal = internal?.kind === "card" && onCreateCard;
      const portalLabel = cardPortal ? t("将引用卡片加入画布") : t("生成网页传送门卡片");
      const result = <>{link}{((url && onCreateWebpage) || cardPortal) && <button type="button" className="webpage-portal-create markdown-inline-action nodrag nopan" title={portalLabel} aria-label={portalLabel}
        onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => {
          event.preventDefault(); event.stopPropagation();
          if (cardPortal && internal) onCreateCard?.(internal.id, internal.teamId);
          else if (url) onCreateWebpage?.(url, event.currentTarget.previousElementSibling?.textContent || new URL(url).hostname);
        }}><WebpagePortalIcon/></button>}</>;
      return referenceId ? <ReferenceFeedbackLink id={referenceId}>{result}</ReferenceFeedbackLink> : result;
    },
    blockquote: ({ children, ...props }) => <blockquote {...props}>{useDecoratedText(children)}</blockquote>,
    code: ({ children, className, node: _node, ...props }) => {
      const { htmlPreviewMode = "code", htmlPreviewSize = "card" } = useContext(MarkdownRenderContext);
      if (/(?:^|\s)language-webpage-portal(?:\s|$)/.test(className || "")) {
        const source = String(children).replace(/\n$/, "");
        if (htmlPreviewMode === "live") return <WebpagePortal source={source}/>;
        if (htmlPreviewMode === "placeholder") return <div className="webpage-portal-placeholder">{t("网页传送门")}：{source}</div>;
      }
      if (/(?:^|\s)language-html-preview(?:\s|$)/.test(className || "")) {
        const source = String(children).replace(/\n$/, "");
        if (htmlPreviewMode === "live") return <CanvasHtmlPreview source={source} size={htmlPreviewSize} />;
        if (htmlPreviewMode === "placeholder") return <div className="canvas-html-placeholder" data-canvas-html-block="true">{t("HTML 交互展示（复制为图片时显示占位）")}</div>;
      }
      return <code {...props} className={className}>{useDecoratedText(children)}</code>;
    },
    del: ({ children, ...props }) => <del {...props}>{useDecoratedText(children)}</del>,
    em: ({ children, ...props }) => <em {...props}>{useDecoratedText(children)}</em>,
    h1: ({ children, ...props }) => <h1 {...props}>{useDecoratedText(children)}</h1>,
    h2: ({ children, ...props }) => <h2 {...props}>{useDecoratedText(children)}</h2>,
    h3: ({ children, ...props }) => <h3 {...props}>{useDecoratedText(children)}</h3>,
    h4: ({ children, ...props }) => <h4 {...props}>{useDecoratedText(children)}</h4>,
    h5: ({ children, ...props }) => <h5 {...props}>{useDecoratedText(children)}</h5>,
    h6: ({ children, ...props }) => <h6 {...props}>{useDecoratedText(children)}</h6>,
    li: ({ children, ...props }) => <li {...props}>{useDecoratedText(children)}</li>,
    p: ({ children, ...props }) => <p {...props}>{useDecoratedText(children)}</p>,
    pre: ({ children, node: _node, ...props }) => {
      const { htmlPreviewMode = "code" } = useContext(MarkdownRenderContext);
      const [code] = Children.toArray(children);
      if (!React.isValidElement<{ className?: string; children?: string }>(code)) return <pre {...props}>{children}</pre>;
      if (htmlPreviewMode !== "code" && /(?:^|\s)language-(?:html-preview|webpage-portal)(?:\s|$)/.test(code.props.className || "")) return <>{children}</>;
      // The Markdown renderer appends one line ending after the literal code.
      const source = (code.props.children ?? "").replace(/\n$/, "");
      return <MarkdownCodeBlock source={source}><pre {...props}>{children}</pre></MarkdownCodeBlock>;
    },
    strong: ({ children, ...props }) => <strong {...props}>{useDecoratedText(children)}</strong>,
    span: ({ children, node: _node, ...props }) => <span {...props}>{useDecoratedText(children)}</span>,
    u: ({ children, node: _node, ...props }) => <u {...props}>{useDecoratedText(children)}</u>,
    table: ({ children, node: _node, ...props }) => <div className="markdown-table-wrap"><table {...props}>{children}</table></div>,
    td: ({ children, ...props }) => <td {...props}>{useDecoratedText(children)}</td>,
    th: ({ children, ...props }) => <th {...props}>{useDecoratedText(children)}</th>
  };

function markReaderBlocks() {
  return (root: { children: { properties?: Record<string, unknown>; position?: { start: { offset?: number }; end: { offset?: number } } }[] }) => {
    for (const block of root.children) {
      if (block.properties && block.position) {
        block.properties["data-reader-from"] = block.position.start.offset;
        block.properties["data-reader-to"] = block.position.end.offset;
      }
    }
  };
}

export const MarkdownContent = memo(function MarkdownContent({ content, className = "", compact = false, htmlPreviewMode = "code", htmlPreviewSize = "card", readerSourceBlocks, renderText, media, onImageWidthChange, onImageLayoutChange, onCreateWebpage, onCreateCard }: MarkdownContentProps) {
  useUiLanguage();
  const classes = ["markdown-content", compact ? "compact" : "", className].filter(Boolean).join(" ");
  const shared = useContext(SharedSnapshotOnly);
  const renderOptions = useMemo(() => ({
    media, renderText, onImageWidthChange, onImageLayoutChange, htmlPreviewMode: shared ? "code" as const : htmlPreviewMode, htmlPreviewSize, onCreateWebpage, onCreateCard
  }), [shared, media, renderText, onImageWidthChange, onImageLayoutChange, htmlPreviewMode, htmlPreviewSize, onCreateWebpage, onCreateCard]);
  return <MarkdownRenderContext.Provider value={renderOptions}><div className={classes}>
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkTextStyles]} rehypePlugins={readerSourceBlocks ? [markReaderBlocks] : undefined}
      /* The reader preserves whitespace. Render each explicit break as exactly one line ending. */
      remarkRehypeOptions={{ handlers: { break: (_state, node) => ({ type: "element", tagName: "br", properties: {}, children: [], position: node.position }) } }}
      components={components} skipHtml urlTransform={(url, key, node) =>
      ((node.tagName === "img" && key === "src" && (url.startsWith(ATTACHMENT_PREFIX) || safeImageUrl(url))) ||
       (node.tagName === "a" && key === "href" && url.startsWith(ATTACHMENT_PREFIX))) ? url : defaultUrlTransform(url)
    }>
      {content}
    </ReactMarkdown>
  </div></MarkdownRenderContext.Provider>;
});

function InlineImage({ src, alt, title, onResize, onArrange }: { src: string; alt: string; title: string; onResize?: (width?: number) => void; onArrange?: (layout: InlineImageLayout) => void }) {
  useUiLanguage();
  const [failed, setFailed] = useState(false);
  const width = inlineImageWidth(title);
  const layout = inlineImageLayout(title), positioned = layout !== "block";
  const renderedWidth = positioned ? 100 : width;
  const ocr = useContext(CanvasImageTextContext);
  return failed ? <span className="inline-image-missing">{t("[图片加载失败：")}{alt}]</span>
    : <span className="inline-image-frame" data-inline-image-layout={layout} style={positioned ? { width: `${width ?? (layout === "center" ? 100 : 45)}%` } : undefined}>
      {onResize && <span className="inline-image-size-controls">
        <label>{t("图片宽度")} <input key={width ?? "auto"} aria-label={t("图片宽度百分比")} type="number" min={10} max={100} step={1} defaultValue={width ?? 100}
          onBlur={event => { const next = event.currentTarget.valueAsNumber; if (event.currentTarget.validity.valid && Number.isInteger(next) && next !== width) onResize(next); }}
          onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} /> %</label>
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => onResize(undefined)}>{t("自动适宽")}</button>
        {onArrange && <select aria-label={t("图片排列")} value={layout} onChange={event => onArrange(event.target.value as InlineImageLayout)}>
          <option value="block">{t("独占一行")}</option><option value="left">{t("居左环绕")}</option><option value="right">{t("居右环绕")}</option><option value="center">{t("图片居中")}</option>
        </select>}
        <span>{width ? `${width}%` : t("自动")}</span>
      </span>}
      {ocr && !onResize ? <CanvasOcrImage key={src} src={src} alt={alt} width={renderedWidth} onError={()=>setFailed(true)}/> : <img className="inline-attachment-image" style={renderedWidth ? { width: `${renderedWidth}%` } : undefined} src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />}
    </span>;
}
