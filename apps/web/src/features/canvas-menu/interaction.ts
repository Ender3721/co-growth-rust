import { captureCanvasTextSelection } from "../../canvasTextSelection";
import { objectOf } from "../../canvasObjects";
import type { CanvasMenuPorts, MenuEvent, MenuNode } from "./contracts";
import type { createCanvasMenu } from "./controller";
import { captureBodyCaret, placeBodyCaret } from "./bodyCaret";

export function createMenuBindings(owner: ReturnType<typeof createCanvasMenu>, ports: CanvasMenuPorts) {
  let origin: { id: string; body: HTMLElement | null; x: number; y: number; time: number } | null = null;
  let caretFrame = 0;
  const stop = (event: MenuEvent) => { event.preventDefault(); event.stopPropagation(); };
  function editAt(event: MenuEvent, id: string, body: HTMLElement) {
    stop(event);
    const caret = captureBodyCaret(body, event.clientX, event.clientY);
    const card = body.closest(".react-flow__node");
    ports.editBody(id);
    cancelAnimationFrame(caretFrame);
    if (!caret || !card) return;
    let attempts = 0;
    const place = () => {
      if (!owner.active || !card.isConnected) return;
      const editor = card.querySelector<HTMLElement>(".node-content-editor");
      if (editor) { editor.focus({ preventScroll: true }); placeBodyCaret(editor, caret); }
      else if (++attempts < 12) caretFrame = requestAnimationFrame(place);
    };
    caretFrame = requestAnimationFrame(place);
  }
  const doubleClick = (event: MenuEvent, node: MenuNode) => {
    if (!owner.active) return;
    const target = event.target instanceof Element ? event.target : null, view = ports.read();
    const body = target?.closest<HTMLElement>(".node-main-content");
    if (body && !target?.closest("input,textarea,select,[contenteditable],button,a") && view.canEdit && !node.data.generating) { editAt(event, node.id, body); return; }
    if (objectOf(node.data.node) || target?.closest("input,textarea,select,[contenteditable],button,a,.react-flow__handle,.react-flow__resize-control")) return;
    const group = view.groups.get(node.id); if (!group) return;
    stop(event); if (node.data.foldedGroup) { ports.expand(node.id); return; }
    ports.flush(); window.getSelection()?.removeAllRanges(); ports.select([...group.nodeIds]); ports.focus();
    owner.replace({ clientX: event.clientX + 12, clientY: event.clientY + 12, flowX: node.position.x, flowY: node.position.y, groupId: group.representative.id, groupOnly: true });
  };
  return {
    reset() { origin = null; if (caretFrame) cancelAnimationFrame(caretFrame); },
    pointer(event: Pick<MouseEvent, "button" | "target" | "clientX" | "clientY">) {
      if (!owner.active) return;
      const now = performance.now();
      if (event.button === 0 && origin && now - origin.time < 600 && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 6) return;
      const target = event.target instanceof Element ? event.target : null, id = target?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
      origin = event.button === 0 && id && !target?.closest("input,textarea,select,[contenteditable],button,a,.react-flow__handle,.react-flow__resize-control,.free-object")
        ? { id, body: target?.closest<HTMLElement>(".node-main-content") ?? null, x: event.clientX, y: event.clientY, time: now } : null;
    },
    captureDoubleClick(event: MenuEvent) {
      if (!owner.active) return;
      const previous = origin; origin = null;
      if (previous && performance.now() - previous.time <= 600 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 6) {
        const node = ports.lookup(previous.id);
        if (node && previous.body && ports.read().canEdit && !node.data.generating) { editAt(event, node.id, previous.body); }
        else if (node) doubleClick(event, node);
        return;
      }
      ports.quickCreate(event);
    },
    doubleClick,
    edge(event: MenuEvent, edge: { id: string }) {
      if (!owner.active || !ports.read().canEdit) return;
      stop(event);
      const position = ports.position({ x: event.clientX, y: event.clientY });
      if (position) owner.replace({ clientX: event.clientX, clientY: event.clientY, flowX: position.x, flowY: position.y, edgeId: edge.id });
    },
    pane(event: MenuEvent) {
      if (!owner.active || !ports.read().canEdit) return;
      event.preventDefault(); const position = ports.position({ x: event.clientX, y: event.clientY }); if (!position) return;
      owner.replace({ clientX: event.clientX, clientY: event.clientY, flowX: position.x, flowY: position.y });
    },
    node(event: MenuEvent, node: MenuNode) {
      if (!owner.active) return;
      const view = ports.read(), group = view.groups.get(node.id);
      const point = { clientX: event.clientX, clientY: event.clientY, flowX: node.position.x, flowY: node.position.y };
      if (node.data.foldedGroup) { stop(event); owner.replace({ ...point, groupId: node.id, groupOnly: true }); return; }
      const target = event.target instanceof Element ? event.target : null;
      const card = target?.closest<HTMLElement>("[data-canvas-selection-card]") ?? null;
      const selection = captureCanvasTextSelection(card, event.clientY);
      if (selection && view.canEdit && !(view.selected.includes(node.id) && view.selected.length > 1)) {
        stop(event); owner.replace({ ...point, nodeIds: [node.id], selection: { ...selection, sourceContent: card?.querySelector<HTMLTextAreaElement>("textarea.node-content-editor")?.value ?? view.nodes.find(item => item.id === node.id)?.content ?? "" }, groupId: group?.representative.id }); return;
      }
      if (!view.reading && target?.closest("input,textarea,select,[contenteditable]")) return;
      stop(event); const ids = view.selected.includes(node.id) ? [...view.selected] : [node.id]; ports.select(ids);
      owner.replace({ ...point, nodeIds: ids, groupId: group?.representative.id });
    },
    selection(event: MenuEvent, selected: { id: string }[]) {
      if (!owner.active) return;
      stop(event); const ids = selected.map(node => node.id); if (!ids.length) return;
      const position = ports.position({ x: event.clientX, y: event.clientY }); if (!position) return;
      ports.select(ids); owner.replace({ clientX: event.clientX, clientY: event.clientY, flowX: position.x, flowY: position.y, nodeIds: ids });
    }
  };
}
