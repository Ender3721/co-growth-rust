export const CANVAS_HTML_LANGUAGE = "html-preview";
export const CANVAS_HTML_MAX_SOURCE_LENGTH = 80_000;

export type CanvasHtmlBlock = Readonly<{ source: string; start: number; end: number }>;

const htmlBlockPattern = /^```html-preview[\t ]*\r?\n([\s\S]*?)\r?\n```[\t ]*$/gm;

export function readCanvasHtmlBlock(content: string): CanvasHtmlBlock | null {
  htmlBlockPattern.lastIndex = 0;
  const match = htmlBlockPattern.exec(content);
  htmlBlockPattern.lastIndex = 0;
  return match ? { source: match[1], start: match.index, end: match.index + match[0].length } : null;
}

export function canvasHtmlSourceError(source: string): string {
  if (!source.trim()) return "HTML 源码不能为空";
  if (source.length > CANVAS_HTML_MAX_SOURCE_LENGTH) return `HTML 源码不能超过 ${CANVAS_HTML_MAX_SOURCE_LENGTH.toLocaleString()} 个字符`;
  if (source.includes("```")) return "HTML 源码不能包含三个连续的反引号";
  return "";
}

export function upsertCanvasHtmlBlock(content: string, source: string): string {
  const error = canvasHtmlSourceError(source);
  if (error) throw new Error(error);
  const block = `\`\`\`${CANVAS_HTML_LANGUAGE}\n${source}\n\`\`\``;
  const existing = readCanvasHtmlBlock(content);
  if (existing) return content.slice(0, existing.start) + block + content.slice(existing.end);
  const separator = content && !content.endsWith("\n\n") ? content.endsWith("\n") ? "\n" : "\n\n" : "";
  return content + separator + block;
}

export function removeCanvasHtmlBlock(content: string): string {
  const existing = readCanvasHtmlBlock(content);
  if (!existing) return content;
  let before = content.slice(0, existing.start), after = content.slice(existing.end);
  if (/(?:\r?\n){2}$/.test(before)) after = after.replace(/^(?:\r?\n)+/, "");
  if (!before.trim() && !after.trim()) return "";
  if (!after && /\r?\n\r?\n$/.test(before)) before = before.replace(/\r?\n\r?\n$/, "");
  return before + after;
}

export function canvasHtmlContext(content: string): string {
  return removeCanvasHtmlBlock(content).trim();
}

/** Accept one provider compatibility fence, but never prose outside it. */
export function normalizeGeneratedCanvasHtml(value: string): string {
  let source = value.trim();
  const fenced = source.match(/^```(?:html|html-preview)?[\t ]*\r?\n([\s\S]*?)\r?\n```[\t ]*$/i);
  if (fenced) source = fenced[1].trim();
  const error = canvasHtmlSourceError(source);
  if (error) throw new Error(error);
  if (!/<(?:!doctype\s+html|html\b|body\b|[a-z][\w:-]*(?:\s|>|\/))/i.test(source)) throw new Error("AI 没有返回可展示的 HTML，请重试");
  return source;
}
