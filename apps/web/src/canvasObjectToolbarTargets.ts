import type { ToolbarRect } from "./contextualToolbarPlacement";

/** On a viewport-sized text box, protect its text first and its caret last. */
export function objectTextProtection(targets: readonly HTMLElement[], caretOnly = false): ToolbarRect[] {
  return targets.flatMap(target => {
    const input = target.querySelector<HTMLTextAreaElement>('[data-canvas-object-inline-editor]');
    const mirror = target.querySelector('.free-text-inline-mirror');
    const text = mirror?.firstChild;
    if (caretOnly && input && text instanceof Text) {
      const range = document.createRange();
      const offset = Math.min(input.selectionEnd, text.length);
      range.setStart(text, offset); range.setEnd(text, Math.min(offset + 1, text.length));
      const rect = range.getBoundingClientRect();
      if (rect.height) return [{ left: rect.left - 4, top: rect.top - 3, right: Math.max(rect.right, rect.left + 1) + 4, bottom: rect.bottom + 3 }];
    }
    return Array.from(target.querySelectorAll('.free-text-content, [data-canvas-selection-content]')).map(content => content.getBoundingClientRect());
  });
}
