import { selectedOffsets, canvasSelectionText } from "./canvasAnnotations";
import { keepReadingSelection } from "./keepReadingSelection";
export type CanvasTextSelection = { image?: import("./canvasImageText").CanvasImageSelection; field?: "body" | "title"; text: string; fullText: string; start: number; end: number; truncated: boolean; anchorY?: number; anchorX?: number; contentText?: string };

const cards = new Map<HTMLElement, (selection: CanvasTextSelection | null) => void>();
let activeCard: HTMLElement | null = null;
let lastSelection: CanvasTextSelection | null = null;
let draggingText = false;
let imageMask: SVGSVGElement | null = null;
let frame = 0;
let releaseSelectionClicks: (() => void) | undefined;

function elementFor(node: Node | null) {
  return node instanceof Element ? node : node?.parentElement ?? null;
}

function cardFor(element: Element | null) {
  const card = element?.closest<HTMLElement>("[data-canvas-selection-card]") ?? null;
  return card && cards.has(card) ? card : null;
}

function markImageRange(range?: Range) {
  const layer = range && elementFor(range.startContainer)?.closest<HTMLElement>("[data-canvas-image-text]");
  const stage = layer?.closest<HTMLElement>(".image-ocr-stage");
  if (!range || range.collapsed || !layer || !stage || !layer.contains(range.endContainer)) {
    imageMask?.remove();
    imageMask = null;
    return;
  }
  const { start, end } = selectedOffsets(layer, range);
  const rectangles = Array.from(layer.querySelectorAll<HTMLElement>("[data-image-char]"))
    .filter(char => Number(char.dataset.imageEnd) > start && Number(char.dataset.imageStart) < end)
    .map(char => {
      const [x, y, w, h] = [char.style.left, char.style.top, char.style.width, char.style.height].map(value => parseFloat(value) / 100);
      return [x, y, w, h].every(Number.isFinite) ? 'M' + x + ',' + y + 'h' + w + 'v' + h + 'h-' + w + 'Z' : '';
    }).join(' ');
  if (imageMask?.parentElement !== stage) {
    imageMask?.remove();
    imageMask = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    imageMask.setAttribute("class", "image-ocr-selection-mask");
    imageMask.setAttribute("viewBox", "0 0 1 1");
    imageMask.setAttribute("preserveAspectRatio", "none");
    imageMask.setAttribute("aria-hidden", "true");
    imageMask.append(document.createElementNS("http://www.w3.org/2000/svg", "path"));
    stage.append(imageMask);
  }
  // One filled path paints overlapping character boxes only once.
  imageMask.firstElementChild?.setAttribute("d", rectangles);
}

export function clearCanvasTextSelection(card?: HTMLElement | null, clearNative = false) {
  if (card && card !== activeCard) return;
  const previous = activeCard;
  activeCard = null;
  lastSelection = null;
  markImageRange();
  if (clearNative && previous) {
    const selection = window.getSelection();
    if (previous.contains(selection?.anchorNode ?? null)) selection?.removeAllRanges();
    const editor = previous.querySelector<HTMLTextAreaElement>("textarea.node-content-editor");
    if (editor) editor.setSelectionRange(editor.selectionEnd, editor.selectionEnd);
  }
  if (previous) cards.get(previous)?.(null);
}

function activeSelectionEditor() {
  const el = document.activeElement;
  return (el instanceof HTMLInputElement && el.matches("input.node-title-input")) ||
    (el instanceof HTMLTextAreaElement && el.matches("textarea.node-content-editor,textarea.canvas-reading-content-editor")) ? el : null;
}

export function captureCanvasTextSelection(card: HTMLElement | null, editorClientY?: number): CanvasTextSelection | null {
  if (!card || !cards.has(card)) return null;
  const active = activeSelectionEditor();
  const editor = active && card.contains(active) ? active : null;
  let field: "body" | "title" = editor instanceof HTMLInputElement ? "title" : "body";
  const selection = window.getSelection();
  let raw = "";
  let start = 0;
  let contentText = "";
  let range: Range | undefined;
  let imageKey: string | null = null;
  let rect: DOMRect | undefined;
  if (editor) {
    start = editor.selectionStart ?? 0;
    raw = editor.value.slice(start, editor.selectionEnd ?? start);
    contentText = editor.value;
    rect = editor.getBoundingClientRect();
  } else if (selection?.rangeCount && !selection.isCollapsed) {
    const candidate = selection.getRangeAt(0);
    const content = elementFor(candidate.startContainer)?.closest("[data-canvas-selection-content],[data-annotation-title]");
    if (content?.hasAttribute("data-annotation-title")) field = "title";
    if (content && card.contains(content) && content.contains(candidate.endContainer)) {
      imageKey = content.getAttribute("data-canvas-image-text");
      range = candidate;
      contentText = canvasSelectionText(content);
      raw = canvasSelectionText(candidate.cloneContents());
      start = selectedOffsets(content as HTMLElement, candidate).start;
      rect = candidate.getBoundingClientRect();
    }
  }
  const trimmed = raw.trim();
  if (!trimmed) { clearCanvasTextSelection(card); return null; }
  // Keep the existing explanation request limit.
  const text = trimmed.slice(0, 240).replace(/[\uD800-\uDBFF]$/, "");
  const bounds = card.getBoundingClientRect();
  const scale = card.offsetHeight > 0 ? bounds.height / card.offsetHeight : 1;
  const clientY = editor ? editorClientY : rect ? rect.top + rect.height / 2 : undefined;
  const anchorY = clientY !== undefined && scale > 0 ? Math.max(0, Math.min(card.offsetHeight,
    (clientY - bounds.top) / scale)) : activeCard === card && lastSelection?.text === text ? lastSelection.anchorY : undefined;
  const anchorX = rect && scale > 0 ? Math.max(0, Math.min(card.offsetWidth, (rect.left + rect.width / 2 - bounds.left) / scale)) : undefined;
  start += raw.length - raw.trimStart().length;
  const next = { ...(imageKey ? {image:{key:imageKey,start,end:start+text.length}} : {}), field, text, contentText, fullText: trimmed, start, end: start + trimmed.length, truncated: text.length < trimmed.length, anchorY, anchorX };
  if (activeCard !== card) clearCanvasTextSelection();
  activeCard = card;
  lastSelection = next;
  markImageRange(range);
  cards.get(card)?.(next);
  return next;
}

function syncSelection() {
  frame = 0;
  const selection = window.getSelection();
  if (draggingText) {
    markImageRange(selection?.rangeCount ? selection.getRangeAt(0) : undefined);
    return;
  }
  const editor = activeSelectionEditor();
  const card = cardFor(editor ?? elementFor(selection?.anchorNode ?? null));
  if (card) captureCanvasTextSelection(card);
  else if (!activeCard?.contains(document.activeElement)) clearCanvasTextSelection();
}

function scheduleSelection() {
  if (!frame) frame = requestAnimationFrame(syncSelection);
}

function pointerDown(event: PointerEvent) {
  const target = event.target instanceof Element ? event.target : null;
  draggingText = Boolean(target?.closest("[data-canvas-selection-content],[data-annotation-title],textarea.node-content-editor,input.node-title-input"));
  if (activeCard && !activeCard.contains(target)) clearCanvasTextSelection();
}

function pointerUp() {
  draggingText = false;
  scheduleSelection();
}

function selectionKeyDown(event: KeyboardEvent) {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const content = elementFor(range.startContainer)?.closest("[data-canvas-selection-content]");
  const card = cardFor(content ?? null);
  if (!card || !content?.contains(range.endContainer)) return;
  const focusedNode = document.activeElement?.closest(".react-flow__node");
  if (focusedNode === card.closest(".react-flow__node")) {
    // React Flow otherwise consumes arrows to move the whole selected card.
    // Keep the browser's native text-selection default action.
    event.stopPropagation();
  }
}

// A single delegated observer serves the canvas, rather than one document
// listener per card. Reading a selection never generates an AI request.
export function watchCanvasTextSelection(card: HTMLElement, onChange: (value: CanvasTextSelection | null) => void) {
  if (!cards.size) {
    document.addEventListener("selectionchange", scheduleSelection);
    document.addEventListener("pointerdown", pointerDown, true);
    releaseSelectionClicks = keepReadingSelection(document.documentElement, "[data-canvas-selection-card] :is([data-canvas-selection-content],[data-annotation-title])");
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("pointercancel", pointerUp, true);
    document.addEventListener("keydown", selectionKeyDown, true);
  }
  cards.set(card, onChange);
  return () => {
    clearCanvasTextSelection(card);
    cards.delete(card);
    if (!cards.size) {
      document.removeEventListener("selectionchange", scheduleSelection);
      document.removeEventListener("pointerdown", pointerDown, true);
      releaseSelectionClicks?.();
      releaseSelectionClicks = undefined;
      document.removeEventListener("pointerup", pointerUp, true);
      document.removeEventListener("pointercancel", pointerUp, true);
      document.removeEventListener("keydown", selectionKeyDown, true);
      cancelAnimationFrame(frame);
      frame = 0;
      draggingText = false;
    }
  };
}
