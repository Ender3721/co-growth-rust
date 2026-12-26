/** Keep a click inside selected reading text from shortening it or starting an editor. */
export function keepReadingSelection(root: HTMLElement, selector: string) {
  let saved: { content: Element; range: Range; backwards: boolean; x: number; y: number } | null = null;
  function forget() { saved = null; }

  function remember(event: MouseEvent) {
    forget();
    if (event.button !== 0 || event.detail !== 1 || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target instanceof Element ? event.target : null;
    const content = target?.closest(selector);
    const selection = window.getSelection();
    if (!content || !selection?.rangeCount || selection.isCollapsed ||
        target?.closest("input,textarea,select,a,button:not([data-annotation-title]),[contenteditable=true]")) return;
    const range = selection.getRangeAt(0);
    if (!content.contains(range.commonAncestorContainer)) return;
    const { clientX: x, clientY: y } = event;
    if (!Array.from(range.getClientRects()).some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) return;
    const backwards = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
    saved = { content, range: range.cloneRange(), backwards, x, y };
  }

  function retain(event: MouseEvent) {
    const click = saved;
    if (!click) return;
    if (event.type === "click") forget();
    if (event.detail !== 1 || Math.hypot(event.clientX - click.x, event.clientY - click.y) > 4 ||
        !(event.target instanceof Node) || !click.content.contains(event.target) ||
        click.range.collapsed || !click.content.contains(click.range.commonAncestorContainer)) {
      forget();
      return;
    }
    // The browser may adjust the selection on mouseup or click. Retain its direction for Shift+Arrow.
    const { startContainer, startOffset, endContainer, endOffset } = click.range;
    const selection = window.getSelection();
    if (click.backwards) selection?.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset);
    else selection?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset);
    event.preventDefault();
    event.stopPropagation();
  }

  root.addEventListener("mousedown", remember, true);
  root.addEventListener("mouseup", retain, true);
  root.addEventListener("click", retain, true);
  root.addEventListener("dragstart", forget, true);
  root.addEventListener("pointercancel", forget, true);
  return () => {
    root.removeEventListener("mousedown", remember, true);
    root.removeEventListener("mouseup", retain, true);
    root.removeEventListener("click", retain, true);
    root.removeEventListener("dragstart", forget, true);
    root.removeEventListener("pointercancel", forget, true);
  };
}
