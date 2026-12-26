import { t } from "./i18n";
import type { CanvasMedia, CanvasNode } from "./types";
import { canvasImageCardSize, readCanvasImageDimensions, type CanvasImageDimensions } from "./canvasImageSizing";
import { attachmentMarkdown } from "./attachments";

export const MULTIMODAL_ACCEPT = "application/pdf,image/*,audio/*,video/*,text/*,.txt,.md,.markdown,.csv,.json,.yaml,.yml,.xml,.html,.htm,.css,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.java,.c,.cpp,.h,.hpp,.sql,.log,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z";
export const MULTIMODAL_FILE_LIMIT = 30 * 1024 * 1024;
export const CANVAS_FILE_BATCH_LIMIT = 10;
export const CANVAS_FILE_BATCH_BYTES = 150 * 1024 * 1024;
export function validateCanvasFiles(files: readonly Pick<File, "name" | "size">[], developer = false) {
  if (developer) return;
  if (files.length > CANVAS_FILE_BATCH_LIMIT) throw new Error(t("一次最多加入 10 个文件，本批文件未加入；请减少文件后重选。"));
  const oversized = files.find(file => file.size > MULTIMODAL_FILE_LIMIT);
  if (oversized) throw new Error(t("文件“{0}”超过 30 MB，本批文件未加入；请减少文件大小后重选。", oversized.name));
  if (files.reduce((total, file) => total + file.size, 0) > CANVAS_FILE_BATCH_BYTES) throw new Error(t("本批文件超过 150 MB，全部未加入；请分批重选。"));
}

export type PreparedCanvasFile = { media: CanvasMedia; fileName?: string; text: string; imageDimensions?: CanvasImageDimensions };
export async function prepareCanvasFiles(files: File[], includeText: boolean): Promise<PreparedCanvasFile[]> {
  if (!files.length) return [];
  const kinds = files.map(multimodalKind);
  // Read derived text/dimensions before publishing the batch, so a read failure adds nothing.
  const details: Array<{ text: string; imageDimensions?: CanvasImageDimensions }> = [];
  const { uploadAttachmentFiles } = await import("./attachmentUploads");
  const media = await uploadAttachmentFiles(files, kinds, async developer => {
    validateCanvasFiles(files, developer);
    for (let index = 0; index < files.length; index++) {
      const file = files[index], kind = kinds[index];
      const url = includeText && kind === "image" ? URL.createObjectURL(file) : "";
      try { details.push({ text: includeText && kind === "text" ? await file.slice(0, 400000).text().then(text => text.slice(0, 100000)) : "",
        imageDimensions: url ? await readCanvasImageDimensions(url) : undefined }); }
      finally { if (url) URL.revokeObjectURL(url); }
    }
  });
  return media.map((media, index) => ({ media, fileName: files[index].name, ...details[index] }));
}

export function canvasFileNodes(files: PreparedCanvasFile[], position: { x: number; y: number }): CanvasNode[] {
  let x = position.x, y = position.y, rowHeight = 580;
  return files.map(({ media, fileName, text, imageDimensions }, index) => {
    if (index && index % 3 === 0) { x = position.x; y += rowHeight + 40; rowHeight = 580; }
    const size = media.kind === "image" ? canvasImageCardSize([imageDimensions]) : undefined;
    const node: CanvasNode = {
    id: crypto.randomUUID(), type: "file", title: fileName || media.fileName || media.title, subtitle: "",
    content: media.kind === "text" ? text : attachmentMarkdown(media),
    comment: "", media: [media], locked: true,
    x, y,
    width: size?.width ?? (media.kind === "audio" ? 420 : 460),
    height: size?.height ?? (media.kind === "audio" ? 280 : media.kind === "file" ? 300 : 580),
    createdAt: media.createdAt, updatedAt: media.createdAt
    };
    x += Math.max(490, node.width! + 30); rowHeight = Math.max(rowHeight, node.height!);
    return node;
  });
}

// Leave headroom below the API's 64 MB JSON request limit, including existing attachments.
export function validateCanvasFileDraft(draft: unknown) {
  if (new TextEncoder().encode(JSON.stringify(draft)).byteLength > 60 * 1024 * 1024) {
    throw new Error(t("加入文件后画布超过可保存大小，本批文件未加入；请减少附件或放到其他画布。"));
  }
}

export function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(t("文件“{0}”读取失败，本批文件未加入。", file.name)));
    reader.onabort = () => reject(new Error(t("文件读取已取消，本批文件未加入。")));
    reader.readAsDataURL(file);
  });
}

export function multimodalKind(file: Pick<File, "name" | "type">): CanvasMedia["kind"] {
  const mime = file.type.toLocaleLowerCase();
  const extension = file.name.split(".").pop()?.toLocaleLowerCase() ?? "";
  if (mime === "application/pdf" || extension === "pdf") return "pdf";
  if (mime.startsWith("image/") || new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]).has(extension)) return "image";
  if (mime.startsWith("audio/") || new Set(["mp3", "wav", "m4a", "ogg", "flac", "aac"]).has(extension)) return "audio";
  if (mime.startsWith("video/") || new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv"]).has(extension)) return "video";
  if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml" || new Set(["txt", "md", "markdown", "csv", "json", "yaml", "yml", "xml", "html", "htm", "css", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "java", "c", "cpp", "h", "hpp", "sql", "log"]).has(extension)) return "text";
  return "file";
}

export function multimodalLabel(kind: CanvasMedia["kind"]) {
  return ({ pdf: t("PDF 文档"), image: t("图片"), audio: t("音频"), video: t("视频"), text: t("文本 / 代码"), file: t("通用文件"), link: t("链接") } as Record<CanvasMedia["kind"], string>)[kind];
}

export function mimeTypeFallback(kind: CanvasMedia["kind"]) {
  return ({ pdf: "application/pdf", image: "image/*", audio: "audio/*", video: "video/*", text: "text/plain", file: "application/octet-stream", link: "text/uri-list" } as Record<CanvasMedia["kind"], string>)[kind];
}

export function formatStructureSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

