import { flushSync } from "react-dom";
import type { CanvasSelectionBindings, CanvasSelectionBindingsOptions } from "./contracts";

const controls = "input,textarea,select,[contenteditable],button,a,label,[role=button],.react-flow__handle,.react-flow__resize-control";
const textRegions = ".node-content,.markdown-content,h3,.structure-node-path";
const boundaries = ".react-flow__node,.canvas-node-card,.canvas-node-card > header,.node-kind,.canvas-overview-title";
const element = (target: EventTarget | null) => target instanceof Element ? target : null;

/** The canvas supplies projection/focus ports; selection rules live beside their state. */
export function createCanvasSelectionBindings({ selection, project, focus, dismissMenu, drawing }: CanvasSelectionBindingsOptions): CanvasSelectionBindings {
  return {
    onPointerDown(event) {
      if (!selection.active) return;
      const target = element(event.target);
      selection.beginPointer({ additive: event.button === 0 && (event.ctrlKey || event.metaKey) && !drawing
        && !target?.closest(`${controls},.nokey`) });
    },
    onNodeClick(event, node) {
      if (!selection.active) return;
      const target = element(event.target);
      if (event.detail > 1 || target?.closest(controls)) return;
      if (event.ctrlKey || event.metaKey) {
        project(selection.toggleFromPointer(node.id));
        focus(); return;
      }
      // Native text selection must retain its range and caret in card content.
      if (!event.shiftKey && window.getSelection()?.toString() && target?.closest(textRegions)) return;
      if (!event.shiftKey && target?.matches(boundaries) && selection.wasOnlyBeforePointer(node.id)) {
        project(selection.clear()); focus(); return;
      }
      if (!event.shiftKey) project(selection.selectGroup([node.id]));
      // React Flow owns Shift toggling; performing another toggle would undo it.
      if (event.shiftKey || !target?.closest(textRegions)) focus();
      else dismissMenu();
    },
    onSelectionStart() {
      if (!selection.active) return;
      // React Flow diffs against its node lookup immediately after this callback.
      flushSync(() => {
        if (selection.startMarquee()) project(selection.ids);
        dismissMenu();
      });
      window.getSelection()?.removeAllRanges();
    },
    onSelectionEnd() {
      if (!selection.active) return;
      selection.endGesture(); focus();
    },
    onPointerCancel() { if (selection.active) selection.endGesture(); }
  };
}
