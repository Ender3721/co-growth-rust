import type { CanvasNode } from "./types";
import { canvasSourceImages } from "./canvasSourceImages";
import { presentationOf } from "./canvasPresentation";

export type ImageTextCharacter = { text: string; start: number; end: number; x: number; y: number; w: number; h: number };
export type CanvasImageText = { version: 1; text: string; chars: ImageTextCharacter[] };
export type CanvasImageSelection = { key: string; start: number; end: number };
export const imageLayerText = new WeakMap<HTMLElement, CanvasImageText>();

export function imageTextKey(source: string) {
  let a = 2166136261, b = 3335557771;
  for (let i = 0; i < source.length; i++) {
    a = Math.imul(a ^ source.charCodeAt(i), 16777619);
    b = Math.imul(b ^ source.charCodeAt(i), 16777619);
  }
  return `image-${source.length}-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}

export function validImageText(value: CanvasImageText | undefined): value is CanvasImageText {
  return !!value && value.version === 1 && typeof value.text === "string" && value.text.length <= 12000
    && Array.isArray(value.chars) && value.chars.length <= 8000 && value.chars.every(c =>
      !!c && typeof c.text === "string" && c.text.length > 0 && c.text.length <= 8
      && Number.isInteger(c.start) && c.start >= 0 && c.end === c.start + c.text.length
      && value.text.slice(c.start, c.end) === c.text
      && [c.x,c.y,c.w,c.h].every(Number.isFinite) && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0
      && c.x + c.w <= 1.001 && c.y + c.h <= 1.001);
}

export function nodeImageText(node: CanvasNode, key: string) {
  const value = presentationOf(node)?.imageTexts?.[key];
  if (!validImageText(value)) return undefined;
  try { return canvasSourceImages(node.id, [node]).some(source => imageTextKey(source.url) === key) ? value : undefined; }
  catch { return undefined; }
}

export function selectedImageText(node: CanvasNode, selection: CanvasImageSelection) {
  const value = nodeImageText(node, selection.key);
  return value && Number.isInteger(selection.start) && Number.isInteger(selection.end) && selection.start >= 0
    && selection.end > selection.start && selection.end <= value.text.length ? value.text.slice(selection.start, selection.end) : "";
}

export function imageSelectionBox(card: HTMLElement, selection?: CanvasImageSelection) {
  if (!selection) return null;
  const layer = card.querySelector<HTMLElement>(`[data-canvas-image-text="${CSS.escape(selection.key)}"]`);
  const value = layer && imageLayerText.get(layer);
  const stage = layer?.parentElement;
  if (!layer || !value || !stage) return null;
  const bounds = stage.getBoundingClientRect();
  const clip = layer.closest<HTMLElement>(".node-content")?.getBoundingClientRect() ?? card.getBoundingClientRect();
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  // The selectable spans use these same normalized OCR boxes. Their parent
  // stays in layout even when movement temporarily hides the selectable layer.
  for (const char of value.chars) {
    if (char.end <= selection.start || char.start >= selection.end) continue;
    const x = bounds.left + char.x * bounds.width, y = bounds.top + char.y * bounds.height;
    const x2 = x + char.w * bounds.width, y2 = y + char.h * bounds.height;
    if (x2 <= clip.left || x >= clip.right || y2 <= clip.top || y >= clip.bottom) continue;
    left = Math.min(left, Math.max(clip.left, x)); right = Math.max(right, Math.min(clip.right, x2));
    top = Math.min(top, Math.max(clip.top, y)); bottom = Math.max(bottom, Math.min(clip.bottom, y2));
  }
  return right > left && bottom > top ? {left,top,width:right-left,height:bottom-top} : null;
}
