import type { MouseEvent, PointerEvent, TouchEvent } from "react";

const interactive = "a,button,input,textarea,select,label,summary,[contenteditable],[role=button],[draggable=true],img,video,audio,iframe,canvas,.inline-image-frame,[data-canvas-selection-isolate]";

// A caret snaps to the nearest text even far past the end of a line. Check
// the adjacent glyphs in viewport coordinates so wrapping and zoom are respected.
function hitsText(body: HTMLElement, x: number, y: number) {
  const caret = document.caretPositionFromPoint?.(x, y);
  const fallback = caret ? null : document.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? fallback?.startContainer;
  if (!(node instanceof Text) || !body.contains(node)) return false;
  const offset = caret?.offset ?? fallback?.startOffset ?? 0;
  const range = document.createRange();
  range.setStart(node, Math.max(0, offset - 1));
  range.setEnd(node, Math.min(node.length, offset + 1));
  for (const rect of range.getClientRects()) {
    if (rect.width && x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 2 && y <= rect.bottom + 2) return true;
  }
  return false;
}

function hitsScrollbar(element: HTMLElement, x: number, y: number) {
  if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth) return false;
  const rect = element.getBoundingClientRect();
  const left = (x - rect.left) * element.offsetWidth / rect.width - element.clientLeft;
  const top = (y - rect.top) * element.offsetHeight / rect.height - element.clientTop;
  return left < 0 || top < 0 || left >= element.clientWidth || top >= element.clientHeight;
}

// React Flow listens for native mouse/touch starts on the enclosing node.
// Leave existing nodrag handlers alone and never cancel the browser's default action.
function protectContent(event: MouseEvent<HTMLDivElement> | TouchEvent<HTMLDivElement>) {
  const body = event.currentTarget, target = event.target;
  if (!(target instanceof Element) || target.closest(".nodrag") || !body.closest(".react-flow__node.draggable")) return;
  const touch = "touches" in event;
  const point = touch ? event.touches[0] : event;
  if (!point || (!touch && event.button !== 0)) return;
  const { clientX: x, clientY: y } = point;
  if (target.closest(interactive) || (target instanceof HTMLElement && hitsScrollbar(target, x, y))
    || (touch && (body.scrollHeight > body.clientHeight || body.scrollWidth > body.clientWidth))
    || (!body.closest(".reading-compact") && hitsText(body, x, y))) event.stopPropagation();
}

export const cardPreviewGestures = {
  onMouseDownCapture: protectContent,
  onTouchStartCapture: protectContent,
  onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.buttons || event.pointerType !== "mouse") return;
    const body = event.currentTarget;
    if (!body.closest(".react-flow__node.draggable") || body.closest(".reading-compact")) return;
    const text = hitsText(body, event.clientX, event.clientY);
    body.toggleAttribute("data-over-text", text);
  }
};
