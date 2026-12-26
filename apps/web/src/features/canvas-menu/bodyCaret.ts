const blocks = "p,h1,h2,h3,h4,h5,h6,pre,li,td,th";

function pointAt(x: number, y: number) {
  const point = document.caretPositionFromPoint?.(x, y);
  if (point) return { node: point.offsetNode, offset: point.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range && { node: range.startContainer, offset: range.startOffset };
}

function matchingBlocks(root: HTMLElement, text: string) {
  return [...root.querySelectorAll<HTMLElement>(blocks)].filter(block => block.textContent === text
    && ![...block.querySelectorAll(blocks)].some(child => child.textContent === text));
}

export function captureBodyCaret(body: HTMLElement, x: number, y: number) {
  const preview = body.querySelector<HTMLElement>(".node-content.locked");
  const point = pointAt(x, y);
  if (!preview || !point || !preview.contains(point.node)) return;
  const element = point.node instanceof Element ? point.node : point.node.parentElement;
  const block = element?.closest<HTMLElement>(blocks);
  let bookmark;
  if (block && preview.contains(block) && block.textContent) {
    const before = document.createRange();
    before.selectNodeContents(block); before.setEnd(point.node, point.offset);
    bookmark = { text: block.textContent, occurrence: matchingBlocks(preview, block.textContent).indexOf(block), offset: before.toString().length };
  }
  return { x, y, scrollTop: preview.scrollTop, bookmark };
}

export function placeBodyCaret(editor: HTMLElement, caret: NonNullable<ReturnType<typeof captureBodyCaret>>) {
  editor.scrollTop = caret.scrollTop;
  const mark = caret.bookmark;
  if (editor instanceof HTMLTextAreaElement) {
    if (!mark) return;
    let start = -1;
    for (let i = 0; i <= mark.occurrence; i++) {
      start = editor.value.indexOf(mark.text, start + 1);
      if (start < 0) return;
    }
    if (start >= 0) editor.setSelectionRange(start + mark.offset, start + mark.offset);
    return;
  }
  // The rendered Markdown and the editor can wrap at different widths. Match the
  // original paragraph and character first, including repeated text and inline formatting.
  let point;
  const block = mark && matchingBlocks(editor, mark.text)[mark.occurrence];
  if (block && mark) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let remaining = mark.offset;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const length = text.textContent?.length ?? 0;
      if (remaining <= length) { point = { node: text, offset: remaining }; break; }
      remaining -= length;
    }
  }
  point ??= pointAt(caret.x, caret.y);
  if (point && editor.contains(point.node))
    editor.dispatchEvent(new CustomEvent("cg-place-text-caret", { detail: point }));
}
