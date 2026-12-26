import { validChatImage, type ChatImage } from "./chatImages";
import type { CanvasMedia, CanvasNode } from "./types";
import { t } from "./i18n";

/** Images retained for viewing the original question, not automatic resending. */
export function canvasQuestionImages(node: CanvasNode): ChatImage[] {
  return (node.media || []).filter(item => item.kind === "image" && item.aiInput === true)
    .map(item => ({ name: item.fileName || item.title, data_url: item.url }));
}

export function canvasImageMedia(images: ChatImage[]): CanvasMedia[] {
  return images.map(image => ({ id: crypto.randomUUID(), kind: "image", aiInput: true,
    title: image.name, fileName: image.name, url: image.data_url,
    mimeType: image.data_url.slice(5, image.data_url.indexOf(";")),
    size: imageBytes(image.data_url), slot: "bottom", storageMode: "data-url",
    createdAt: new Date().toISOString() }));
}

function imageBytes(data: string) {
  const value = data.slice(data.indexOf(",") + 1);
  return Math.floor(value.length * 3 / 4) - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
}

/** Catch invalid/oversized drafts before creating an unsaveable failure node.
 * The server independently verifies actual image headers and dimensions. */
export function canvasRequestImageError(request: Record<string, unknown>): string | null {
  const groups: unknown[] = [request.images];
  for (const key of ["conversation_history", "turns"]) {
    const turns = request[key];
    if (Array.isArray(turns)) for (const turn of turns) {
      if (!turn || typeof turn !== "object") continue;
      if (turn.role === "assistant" && turn.images !== undefined && (!Array.isArray(turn.images) || turn.images.length)) return t("图片只能附在用户问题中");
      groups.push(turn.images);
    }
  }
  let count = 0, bytes = 0;
  for (const group of groups) {
    if (group === undefined) continue;
    if (!Array.isArray(group) || group.length > 4) return t("每次提问最多可发送 4 张图片");
    let groupBytes = 0;
    for (const image of group) {
      if (!image || typeof image.name !== "string" || !image.name.trim() || image.name.length > 200
        || !validChatImage(image)) return t("图片已失效，请移除后重新选择");
      const size = imageBytes(image.data_url);
      if (size < 1 || size > 2 * 1024 * 1024) return t("发送的单张图片不能超过 2 MB");
      groupBytes += size; count++;
    }
    if (groupBytes > 6 * 1024 * 1024) return t("每次提问的图片总大小不能超过 6 MB");
    bytes += groupBytes;
  }
  return count > 12 || bytes > 12 * 1024 * 1024
    ? t("本段对话图片较多，请减少所选轮次或新建问答（最多 12 张、共 12 MB）") : null;
}

export function canvasImageErrorMessage(message: string): string {
  if (message.includes("chat_image_model_unsupported")) return t("当前模型不支持图片，请选择支持图片的模型。");
  if (message.includes("chat_image_ai_unavailable")) return t("图片识别服务暂不可用，请稍后重试。");
  if (["chat_image_invalid", "chat_image_dimensions_invalid", "chat_image_animation_unsupported"].some(code => message.includes(code))) return t("图片无法读取，请选择有效的 PNG、JPEG 或 WebP 图片");
  if (["chat_image_too_large", "chat_images_too_large", "chat_image_context_too_large"].some(code => message.includes(code))) return t("图片总大小超出限制，请减少图片后重试。");
  return message;
}
