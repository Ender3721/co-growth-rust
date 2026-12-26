/** Pan the canvas while the native body selection is held against a visible edge. */
export function watchTextSelectionPan(surface: HTMLElement, panBy: (dy: number) => void) {
  let gesture: AbortController | undefined;
  let frame = 0;
  const stop = () => {
    gesture?.abort();
    gesture = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
  };
  function start(event: PointerEvent) {
    if (!event.isPrimary || event.pointerType === "touch" || event.button !== 0) return;
    stop();
    const body = event.target instanceof Element
      ? event.target.closest<HTMLElement>(".node-content-editor, [data-canvas-selection-content]") : null;
    if (!body) return;
    let x = event.clientX, y = event.clientY;
    const pointerId = event.pointerId;
    const editor = body instanceof HTMLTextAreaElement ? body : null;
    function tick() {
      frame = 0;
      if (!body?.isConnected) return stop();
      const selection = window.getSelection();
      const selecting = editor ? editor.selectionStart !== editor.selectionEnd
        : selection && !selection.isCollapsed && body.contains(selection.anchorNode);
      if (!selecting) return;
      const bounds = surface.getBoundingClientRect(), text = body.getBoundingClientRect();
      const top = Math.max(0, bounds.top), bottom = Math.min(window.innerHeight, bounds.bottom);
      const edge = 48;
      const speed = (distance: number) => Math.min(16, Math.ceil((edge - distance) / 3));
      let dy = 0;
      if (y > bottom - edge) dy = -Math.min(speed(bottom - y), Math.max(0, text.bottom - bottom));
      else if (y < top + edge) dy = Math.min(speed(y - top), Math.max(0, top - text.top));
      if (Math.abs(dy) < 0.5) return;

      // A transformed canvas moves under a stationary pointer without a mousemove.
      // Extend from the native anchor to the character now under that pointer.
      const point = document.caretPositionFromPoint?.(
        Math.max(text.left + 1, Math.min(x, text.right - 1)),
        Math.max(top + 1, Math.min(y, bottom - 1))
      );
      if (editor && point?.offsetNode === editor) {
        const anchor = editor.selectionDirection === "backward" ? editor.selectionEnd : editor.selectionStart;
        const end = point.offset;
        editor.setSelectionRange(Math.min(anchor, end), Math.max(anchor, end), end < anchor ? "backward" : "forward");
      } else if (!editor && selection && point && body.contains(point.offsetNode)) {
        selection.extend(point.offsetNode, point.offset);
      }
      panBy(dy);
      frame = requestAnimationFrame(tick);
    }
    gesture = new AbortController();
    const options = { capture: true, signal: gesture.signal };
    window.addEventListener("pointermove", next => {
      if (next.pointerId !== pointerId) return;
      if (!(next.buttons & 1)) return stop();
      x = next.clientX; y = next.clientY;
      if (!frame) frame = requestAnimationFrame(tick);
    }, options);
    const end = (next: PointerEvent) => { if (next.pointerId === pointerId) stop(); };
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
    window.addEventListener("blur", stop, options);
  }
  surface.addEventListener("pointerdown", start, true);
  return () => { stop(); surface.removeEventListener("pointerdown", start, true); };
}
