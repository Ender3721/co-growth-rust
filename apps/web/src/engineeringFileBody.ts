import { prepareCanvasFiles, multimodalKind } from "./canvasFiles";
import { attachmentMarkdown } from "./attachments";
import type { CanvasNode, CanvasMedia } from "./types";
import { t } from "./i18n";

const languages: Record<string, string> = { py: "python", js: "javascript", jsx: "jsx", ts: "typescript", tsx: "tsx", mjs: "javascript", cjs: "javascript", json: "json", yaml: "yaml", yml: "yaml", toml: "toml", sh: "bash", bash: "bash", ps1: "powershell", rs: "rust", go: "go", java: "java", c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp", rb: "ruby", php: "php", sql: "sql", css: "css", html: "html", xml: "xml", vue: "vue", svelte: "svelte" };

export function engineeringFileName(node: CanvasNode) {
  return (node.sourceTerm || node.title).split("/").pop() || node.title;
}

export function isEngineeringFileNode(node: CanvasNode) {
  return node.type === "file" && (Boolean(node.sourceTerm) || !node.media?.some(item => item.fileName));
}

export function engineeringFilePlaceholder(node: CanvasNode) {
  if (!isEngineeringFileNode(node)) return false;
  if (!node.content.trim()) return true;
  const lines = node.content.split(/\r?\n/);
  return lines.length === 3 && lines[0] === t("相对路径：{0}", node.sourceTerm || node.title)
    && lines[1].startsWith(t("大小：")) && [t("未上传文件本体"), t("文件本体已上传")].includes(lines[2]);
}

function codeContent(text: string, language: string) {
  const longest = (character: string) => Math.max(2, ...(text.match(new RegExp(character + "+", "g")) || []).map(run => run.length));
  const ticks = longest("`"), tildes = longest("~");
  const fence = (ticks <= tildes ? "`" : "~").repeat(Math.min(ticks, tildes) + 1);
  return `${fence}${language}\n${text}\n${fence}`;
}

export async function prepareEngineeringFileBody(file: File, existingMedia?: CanvasMedia) {
  const extension = file.name.split(".").pop()?.toLocaleLowerCase() || "";
  const plain = multimodalKind(file) === "text" || extension in languages || /^(?:Dockerfile|Makefile|\.gitignore|\.env(?:\..*)?)$/i.test(file.name);
  const source = plain && multimodalKind(file) === "file" ? new File([file], file.name, { type: "text/plain", lastModified: file.lastModified }) : file;
  if (!plain) {
    const media = existingMedia || (await prepareCanvasFiles([source], false))[0].media;
    return { media, content: attachmentMarkdown(media), truncated: false, text: false };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  let raw: string;
  try { raw = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error(t("文件“{0}”的文本编码无法识别，请先另存为 UTF-8 后重试。", file.name)); }
  if (raw.includes("\0")) throw new Error(t("文件“{0}”包含二进制内容，无法作为文本读取。", file.name));
  const markdown = extension === "md" || extension === "markdown";
  let text = raw.slice(0, 100000), content = markdown ? text : codeContent(text, languages[extension] || "text");
  while (content.length > 100000) {
    text = text.slice(0, Math.max(0, text.length - (content.length - 100000)));
    content = codeContent(text, languages[extension] || "text");
  }
  const media = existingMedia || (await prepareCanvasFiles([source], false))[0].media;
  return { media, content, truncated: text.length < raw.length, text: true };
}
