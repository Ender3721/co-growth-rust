import { t } from "./i18n";

export type ChatImage = { name: string; data_url: string };
export const CHAT_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
export const CHAT_IMAGE_MAX_COUNT = 4;
export const CHAT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const CHAT_IMAGE_TOTAL_MAX_BYTES = 6 * 1024 * 1024;
export const CHAT_IMAGE_HISTORY_MAX_COUNT = 12;
export const CHAT_IMAGE_HISTORY_MAX_BYTES = 12 * 1024 * 1024;
export const CHAT_IMAGE_SOURCE_MAX_BYTES = 12 * 1024 * 1024;
export const CHAT_IMAGE_MAX_PIXELS = 40_000_000;
export const CHAT_IMAGE_MAX_EDGE = 2048;

export function chatImageBytes(image: ChatImage) {
  const data = image.data_url.split(",", 2)[1] || "";
  return Math.floor(data.length * 3 / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
}

export function validChatImage(image: unknown): image is ChatImage {
  if (!image || typeof image !== "object") return false;
  const item = image as ChatImage;
  if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 200 || typeof item.data_url !== "string") return false;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item.data_url);
  if (!match || match[2].length % 4 || chatImageBytes(item) <= 0 || chatImageBytes(item) > CHAT_IMAGE_MAX_BYTES) return false;
  try {
    const binary = atob(match[2]);
    if (btoa(binary) !== match[2]) return false;
    const dimensions = encodedDimensions(Uint8Array.from(binary, char => char.charCodeAt(0)));
    return dimensions.mime === "image/" + match[1] && dimensions.width > 0 && dimensions.height > 0
      && dimensions.width <= 16384 && dimensions.height <= 16384 && dimensions.width * dimensions.height <= CHAT_IMAGE_MAX_PIXELS;
  } catch { return false; }
}

export function defaultImageQuestion(images: readonly ChatImage[]) {
  if (!images.length) return "";
  return images.length > 1 ? t("请描述这些图片，并读取其中可见的文字。") : t("请描述这张图片，并读取其中可见的文字。");
}

function invalidImage(): never { throw new Error(t("图片无法读取，请选择有效的 PNG、JPEG 或 WebP 图片")); }

/** Check dimensions before asking the browser to allocate decoded pixels. */
function encodedDimensions(bytes: Uint8Array): { width: number; height: number; mime: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (bytes.length >= 45 && bytes[0] === 137 && ascii(1, 7) === "PNG\r\n\x1a\n") {
    let width = 0, height = 0, ended = false, pixels = false;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset), kind = ascii(offset + 4, 4);
      if (offset + length + 12 > bytes.length) invalidImage();
      if (offset === 8) {
        if (kind !== "IHDR" || length !== 13) invalidImage();
        width = view.getUint32(16); height = view.getUint32(20);
      }
      if (kind === "IDAT" && length > 0) pixels = true;
      offset += length + 12;
      if (kind === "IEND") { ended = length === 0 && offset === bytes.length; break; }
    }
    if (!ended || !pixels) invalidImage();
    return { width, height, mime: "image/png" };
  }
  if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && view.getUint16(bytes.length - 2) === 0xffd9) {
    let width = 0, height = 0, scan = false;
    for (let offset = 2; offset + 4 <= bytes.length;) {
      if (bytes[offset++] !== 0xff) invalidImage();
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda) { scan = offset + 4 < bytes.length; break; }
      if (marker === 0xd9) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      if (offset + 2 > bytes.length) invalidImage();
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) invalidImage();
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (size < 8) invalidImage();
        width = view.getUint16(offset + 5); height = view.getUint16(offset + 3);
      }
      offset += size;
    }
    if (!scan) invalidImage();
    return { width, height, mime: "image/jpeg" };
  }
  if (bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP" && view.getUint32(4, true) + 8 === bytes.length) {
    let width = 0, height = 0, pixels = false, offset = 12;
    while (offset + 8 <= bytes.length) {
      const kind = ascii(offset, 4), length = view.getUint32(offset + 4, true), start = offset + 8;
      if (start + length > bytes.length) invalidImage();
      if (kind === "VP8X" && (length !== 10 || bytes[start] & 0x02)) throw new Error(t("请使用静态图片，暂不支持动画图片"));
      if (kind === "VP8L" && length >= 5 && bytes[start] === 0x2f) {
        const bits = view.getUint32(start + 1, true);
        width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; pixels = true;
      }
      if (kind === "VP8 " && length >= 10 && bytes[start + 3] === 0x9d && bytes[start + 4] === 0x01 && bytes[start + 5] === 0x2a) {
        width = view.getUint16(start + 6, true) & 0x3fff; height = view.getUint16(start + 8, true) & 0x3fff; pixels = true;
      }
      offset = start + length + (length % 2);
    }
    if (!pixels || offset !== bytes.length) invalidImage();
    return { width, height, mime: "image/webp" };
  }
  invalidImage();
}

async function encodeImage(file: File, preserveResolution = false): Promise<ChatImage> {
  if (!file.size || file.size > CHAT_IMAGE_SOURCE_MAX_BYTES) throw new Error(t("图片不能为空，原文件不能超过 12 MB"));
  if (!/^image\/(?:png|jpeg|webp)$/.test(file.type)) throw new Error(t("请选择 PNG、JPEG 或 WebP 图片"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  const header = encodedDimensions(bytes);
  if (header.mime !== file.type) invalidImage();
  if (!header.width || !header.height || header.width > 16384 || header.height > 16384 || header.width * header.height > CHAT_IMAGE_MAX_PIXELS) throw new Error(t("图片尺寸过大，请使用不超过 4000 万像素的图片"));
  const image = await createImageBitmap(file).catch(() => invalidImage());
  try {
    if (!image.width || !image.height || image.width * image.height > CHAT_IMAGE_MAX_PIXELS) throw new Error(t("图片尺寸过大，请使用不超过 4000 万像素的图片"));
    const name = (file.name || t("剪贴板图片")).slice(0, 200);
    if (preserveResolution && file.size <= CHAT_IMAGE_MAX_BYTES) {
      // Validate decoding first, then retain the original screenshot bytes and text detail.
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      return { name, data_url: `data:${file.type};base64,${btoa(binary)}` };
    }
    const ratio = preserveResolution ? 1 : Math.min(1, CHAT_IMAGE_MAX_EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) invalidImage();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = { name, data_url: canvas.toDataURL("image/png") };
    if (chatImageBytes(result) <= CHAT_IMAGE_MAX_BYTES) return result;
    // JPEG needs an explicit background for formerly transparent pixels.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of preserveResolution ? [0.9, 0.8] : [0.9, 0.8, 0.65, 0.5]) {
      result = { name, data_url: canvas.toDataURL("image/jpeg", quality) };
      if (chatImageBytes(result) <= CHAT_IMAGE_MAX_BYTES) return result;
    }
    throw new Error(preserveResolution ? t("图片保留清晰度后仍超过 2 MB，请裁剪所需区域或拆分截图后重试；原图未修改") : t("图片压缩后仍超过 2 MB，请缩小后重试"));
  } finally { image.close(); }
}

/** Source cards may contain long screenshots: never reduce their pixel dimensions silently. */
export const prepareSourceChatImage = (file: File) => encodeImage(file, true);

/** Returns only newly prepared images. Existing images count toward the limits. */
export async function prepareChatImages(files: readonly File[], existing: readonly ChatImage[] = []): Promise<ChatImage[]> {
  if (files.length + existing.length > CHAT_IMAGE_MAX_COUNT) throw new Error(t("每次最多发送 4 张图片"));
  const prepared: ChatImage[] = [];
  let total = existing.reduce((sum, image) => sum + chatImageBytes(image), 0);
  // Sequential decoding keeps peak pixel allocation bounded.
  for (const file of files) {
    const image = await encodeImage(file);
    total += chatImageBytes(image);
    if (total > CHAT_IMAGE_TOTAL_MAX_BYTES) throw new Error(t("图片总大小超过 6 MB，请减少图片后重试"));
    prepared.push(image);
  }
  return prepared;
}
