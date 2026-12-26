import type { Node as DocumentNode } from "prosemirror-model";
import { NodeSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import type { EditorView, NodeView } from "prosemirror-view";
import { inlineImageLayout, inlineImageTitle, inlineImageWidth } from "./inlineImageSizing";
import { t } from "./i18n";

/** Resize this Markdown occurrence; original attachment bytes stay untouched. */
export function inlineImageNodeView(node: DocumentNode, view: EditorView, getPos: () => number | undefined,
  options: {url: (node: DocumentNode) => string; disabled: () => boolean}): NodeView {
  const frame = document.createElement("span"), img = document.createElement("img"), handle = document.createElement("button");
  frame.className = "rich-image-frame"; frame.contentEditable = "false";
  handle.type = "button"; handle.className = "rich-image-resize nodrag nopan";
  handle.setAttribute("aria-label", t("拖动等比缩放图片")); handle.title = t("拖动等比缩放图片"); handle.tabIndex = -1;
  frame.append(img, handle);
  let current = node, cancelDrag: (() => void) | undefined;
  const paint = () => {
    const title = current.attrs.title || "", layout = inlineImageLayout(title), width = inlineImageWidth(title);
    img.src = options.url(current); img.alt = current.attrs.alt || t("图片附件"); img.title = title;
    img.setAttribute("data-markdown-src", current.attrs.src);
    frame.dataset.inlineImageLayout = layout;
    frame.style.width = width ? `${width}%` : layout === "left" || layout === "right" ? "45%" : "";
    handle.disabled = options.disabled();
  };
  paint();
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || options.disabled() || view.isDestroyed) return;
    event.preventDefault(); event.stopPropagation(); cancelDrag?.();
    const position = getPos(), parent = frame.parentElement;
    if (position === undefined || !parent) return;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)));
    const bounds = img.getBoundingClientRect(), scale = bounds.width / img.clientWidth;
    const available = parent.clientWidth - parseFloat(getComputedStyle(parent).paddingLeft || "0") - parseFloat(getComputedStyle(parent).paddingRight || "0");
    if (!Number.isFinite(scale) || scale <= 0 || available <= 0) return;
    const layout = inlineImageLayout(current.attrs.title || ""), direction = layout === "right" ? -1 : 1, multiplier = layout === "center" ? 2 : 1;
    const startWidth = frame.clientWidth, source = current.attrs.src, startX = event.clientX;
    let width = Math.max(10, Math.min(100, Math.round(startWidth / available * 100))), moved = false;
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      if (options.disabled()) { finish(false); return; }
      next.preventDefault(); next.stopPropagation();
      moved ||= Math.abs(next.clientX - startX) >= 2;
      width = Math.max(10, Math.min(100, Math.round((startWidth + direction * multiplier * (next.clientX - startX) / scale) / available * 100)));
      frame.style.width = `${width}%`;
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true); window.removeEventListener("keydown", key, true); window.removeEventListener("blur", cancel);
      cancelDrag = undefined; paint();
      if (!commit || !moved || options.disabled() || view.isDestroyed) return;
      const pos = getPos(), latest = pos === undefined ? null : view.state.doc.nodeAt(pos);
      if (pos === undefined || latest?.type.name !== "image" || latest.attrs.src !== source) return;
      const tr = closeHistory(view.state.tr).setNodeMarkup(pos, undefined, {...latest.attrs, title: inlineImageTitle(latest.attrs.title || "", {width})});
      tr.setSelection(NodeSelection.create(tr.doc, pos)); view.dispatch(tr);
      // Keep the drag as one isolated undo step, even when typing follows it.
      view.dispatch(closeHistory(view.state.tr)); view.focus();
    };
    // Let canvas/document capture listeners observe pointerup and release their
    // own interaction guards even though the image owns this resize gesture.
    const up = (next: PointerEvent) => { if (next.pointerId === event.pointerId) {next.preventDefault(); finish(true);} };
    const cancel = () => finish(false), key = (next: KeyboardEvent) => {if (next.key === "Escape") {next.preventDefault(); next.stopPropagation(); cancel();}};
    cancelDrag = cancel;
    window.addEventListener("pointermove", move, {capture: true, passive: false}); window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true); window.addEventListener("keydown", key, true); window.addEventListener("blur", cancel);
  };
  handle.addEventListener("pointerdown", down);
  return {dom: frame, update(next) {if (next.type.name !== "image") return false; current = next; if (!cancelDrag) paint(); return true;},
    selectNode() {frame.classList.add("ProseMirror-selectednode");}, deselectNode() {frame.classList.remove("ProseMirror-selectednode");},
    stopEvent: event => event.target === handle, ignoreMutation: () => true,
    destroy() {cancelDrag?.(); handle.removeEventListener("pointerdown", down);} };
}
