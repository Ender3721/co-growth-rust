// When the pointer is on a title or border, scroll the card's reading area.
// Check only the hovered node, using live dimensions so edits and late images count.
const readingAreas = ".node-content, .node-content-editor, .inline-image-preview, .multimodal-viewer, .canvas-concise-text, .canvas-group-dots";

function canScrollVertically(element: Element): element is HTMLElement {
  return element instanceof HTMLElement && element.clientHeight > 0
    && element.scrollHeight - element.clientHeight > 1
    && /^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY);
}

function findCardScroller(hit: Element, node: Element) {
  for (let element: Element | null = hit; element && element !== node; element = element.parentElement) {
    if (canScrollVertically(element)) return element;
  }
  for (const selector of [readingAreas, ".node-card-body, textarea"]) {
    for (const element of node.querySelectorAll(selector)) {
      if (canScrollVertically(element)) return element;
    }
  }
  return null;
}

export function scrollCardWithWheel(event: WheelEvent, hit: Element, node: Element) {
  if (hit.closest(".canvas-overview-title")) return false;
  const scroller = findCardScroller(hit, node);
  if (!scroller) return false;
  event.stopPropagation();
  const mode = event.deltaMode;
  const atEdge = event.deltaY < 0 ? scroller.scrollTop <= 0
    : scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
  if (atEdge) {
    // Reading through the last line must not suddenly zoom or scroll the page.
    event.preventDefault();
  } else if (!(event.target instanceof Node && scroller.contains(event.target))) {
    event.preventDefault();
    const unit = mode === WheelEvent.DOM_DELTA_PAGE ? scroller.clientHeight
      : mode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(scroller).lineHeight) || 16 : 1;
    scroller.scrollTop += event.deltaY * unit;
  }
  // Over the reading area itself, keep native wheel movement and trackpad inertia.
  return true;
}
