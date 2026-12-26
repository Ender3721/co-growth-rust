import { useEffect, useRef, useState, type RefObject } from "react";
import { useReactFlow } from "@xyflow/react";
import { scrollCardWithWheel } from "./canvasCardWheel";
import { keyBinding, mouseBinding, mouseControls, shortcutKeys, shortcutTargetAllowed, useShortcutBindings } from "./keyboardShortcuts";

/** Own canvas press/hold gestures together so a short menu press can share a key with selection. */
export function CanvasMiddlePan({ surface, mode, canvasId, canEdit, onSelect }: {
  surface: RefObject<HTMLDivElement | null>; mode: "select" | "pan" | "draw"; canvasId: string; canEdit: boolean; onSelect: (ids: string[]) => void;
}) {
  const flow = useReactFlow(), bindings = useShortcutBindings();
  const latest = useRef({ canEdit, onSelect }); latest.current = { canEdit, onSelect };
  const tail = useRef<{ button: number; until: number } | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const root = surface.current;
    if (!root) return;
    const drawing = mode === "draw";
    type Point = { x: number; y: number; target: Element };
    type Gesture = { kind: "pan" | "box" | null; menu: boolean; pointer?: number; key?: string; button: number;
      start: Point; point: Point; moved: boolean; held: boolean; timer?: number; selected: string[];
      modifiers: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean } };
    let active: Gesture | null = null, drawingPointer: number | null = null, lastPoint: Point | null = null;
    let replayingMenu = false;
    const consume = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    const eligible = (event: MouseEvent | KeyboardEvent) => shortcutTargetAllowed(event, root) && !(event.target instanceof Element && event.target.closest(mouseControls));
    const clear = () => {
      const current = active; active = null; setBox(null); delete root.dataset.middlePan;
      if (current?.timer !== undefined) window.clearTimeout(current.timer);
      if (current?.pointer !== undefined && root.hasPointerCapture(current.pointer)) root.releasePointerCapture(current.pointer);
    };
    const cancel = () => {
      if (active && active.button >= 0) tail.current = { button: active.button, until: performance.now() + 800 };
      clear();
    };
    const drawBox = (gesture: Gesture) => {
      if (!latest.current.canEdit) return;
      const rect = root.getBoundingClientRect(), a = gesture.start, b = gesture.point;
      setBox({ left: Math.min(a.x,b.x) - rect.left, top: Math.min(a.y,b.y) - rect.top, width: Math.abs(a.x-b.x), height: Math.abs(a.y-b.y) });
    };
    const advance = (x: number, y: number) => {
      if (!active) return;
      const current = active, previous = current.point;
      current.point = { ...current.point, x, y };
      if (!current.moved && Math.hypot(x-current.start.x,y-current.start.y) <= 6) return;
      current.moved = true; current.held = true;
      if (current.kind === "pan") {
        root.dataset.middlePan = "true";
        const viewport = flow.getViewport();
        // Include the threshold distance on the first movement.
        const origin = root.dataset.panStarted ? previous : current.start;
        root.dataset.panStarted = "true";
        void flow.setViewport({ ...viewport, x: viewport.x+x-origin.x, y: viewport.y+y-origin.y });
      } else if (current.kind === "box") drawBox(current);
    };
    const openMenu = (gesture: Gesture) => {
      let target = gesture.start.target;
      if (!root.contains(target) || target.closest(mouseControls)) target = root.querySelector(".react-flow__pane") || root;
      replayingMenu = true;
      try { target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, button: 2, clientX: gesture.point.x, clientY: gesture.point.y, ...gesture.modifiers })); }
      finally { replayingMenu = false; }
    };
    const finish = (valid: boolean) => {
      const current = active; if (!current) return;
      if (current.button >= 0) tail.current = { button: current.button, until: performance.now() + 800 };
      clear(); delete root.dataset.panStarted;
      if (!valid) return;
      if (current.kind === "box" && current.moved && latest.current.canEdit) {
        const a = flow.screenToFlowPosition({ x: current.start.x, y: current.start.y }), b = flow.screenToFlowPosition({ x: current.point.x, y: current.point.y });
        const nodes = flow.getIntersectingNodes({ x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), width: Math.abs(a.x-b.x), height: Math.abs(a.y-b.y) }, true).filter(node => !node.hidden);
        latest.current.onSelect([...new Set([...current.selected, ...nodes.map(node => node.id)])]);
        root.focus({ preventScroll: true });
      } else if (current.menu && !current.moved && !current.held) openMenu(current);
    };
    const start = (event: MouseEvent | KeyboardEvent, binding: string, point: Point, pointer?: number, key?: string) => {
      const boxSelect = shortcutKeys("canvas.boxSelect", bindings).includes(`Hold+${binding}`);
      const pan = shortcutKeys("canvas.dragPan", bindings).includes(`Drag+${binding}`) || (bindings["canvas.dragPan"] === undefined && !drawing && binding === "Mouse2");
      const menu = shortcutKeys("canvas.menu", bindings).includes(binding);
      if (!boxSelect && !pan && !menu) return false;
      consume(event); delete root.dataset.panStarted;
      active = { kind: boxSelect ? "box" : pan ? "pan" : null, menu, pointer, key, button: event instanceof MouseEvent ? event.button : -1,
        start: point, point, moved: false, held: false, selected: event.shiftKey ? flow.getNodes().filter(node=>node.selected).map(node=>node.id) : [],
        modifiers: { ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey } };
      const current = active;
      if (boxSelect) current.timer = window.setTimeout(() => { if (active === current) { current.held = true; drawBox(current); } }, 300);
      if (pointer !== undefined) root.setPointerCapture(pointer);
      return true;
    };
    const down = (event: PointerEvent) => {
      tail.current = null;
      const target = event.target instanceof Element ? event.target : null;
      // A left drawing stroke always wins, including when a keyboard hold is active.
      if (drawing && event.button === 0 && target?.closest(".canvas-draw-surface")) { cancel(); drawingPointer = event.pointerId; return; }
      if (event.pointerType !== "mouse" || !target || active || !eligible(event) || event.buttons !== [1,4,2,8,16][event.button]) return;
      const binding = mouseBinding(event);
      if (!binding || !start(event, binding, { x: event.clientX, y: event.clientY, target }, event.pointerId)) {
        if (event.button === 1) event.preventDefault();
      }
    };
    const move = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && root.contains(target) && !target.closest(mouseControls)) lastPoint = { x: event.clientX, y: event.clientY, target };
      if (!active || (active.pointer !== undefined && event.pointerId !== active.pointer)) return;
      // Once started, a held keyboard gesture may sweep across card controls.
      // Starting in a control is still blocked, and modal/surface ownership remains checked.
      if ((active.pointer !== undefined && event.buttons !== [1,4,2,8,16][active.button]) || (drawing && (event.buttons & 1)) || !shortcutTargetAllowed(event, root, true)) { cancel(); return; }
      consume(event); advance(event.clientX, event.clientY);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId === drawingPointer) drawingPointer = null;
      if (active?.pointer !== event.pointerId) return;
      const valid = event.type === "pointerup" && event.button === active.button && event.buttons === 0 && eligible(event);
      consume(event); if (valid) advance(event.clientX,event.clientY); finish(valid);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { cancel(); return; }
      if (event.repeat || active || drawingPointer !== null || !eligible(event)) return;
      const binding = keyBinding(event); if (!binding) return;
      const bounds = root.getBoundingClientRect();
      const point = lastPoint || { x: bounds.x+bounds.width/2, y: bounds.y+bounds.height/2, target: root.querySelector(".react-flow__pane") || root };
      start(event, binding, point, undefined, event.code || event.key.toLowerCase());
    };
    const keyup = (event: KeyboardEvent) => {
      if (!active?.key || active.key !== (event.code || event.key.toLowerCase())) return;
      const valid = eligible(event); consume(event); finish(valid);
    };
    const mouse = (event: MouseEvent) => {
      if (replayingMenu) return;
      const owner = active && active.button >= 0 ? active : tail.current && performance.now() <= tail.current.until ? tail.current : null;
      if (owner && event.button === owner.button) { consume(event); return; }
      const target = event.target instanceof Element ? event.target : null;
      if (mode === "pan" && target?.closest(".react-flow__node") && mouseBinding(event) === "Mouse0") {
        const field = target.closest<HTMLElement>("input,textarea,[contenteditable=true]");
        if (event.type === "mousedown" && shortcutTargetAllowed(event, root, true)) {
          // Focus opens some card editors. Wait for a click before opening one.
          if (field && !field.contains(document.activeElement)) event.preventDefault();
          // React Flow ignores the original press inside nopan. Its pane handles
          // the drag and suppresses the subsequent click only if the pointer moved.
          if (target.closest(".nopan")) root.querySelector(".react-flow__pane")?.dispatchEvent(new MouseEvent("mousedown", event));
        } else if (event.type === "click" && field && !field.contains(document.activeElement)) {
          field.focus({ preventScroll: true });
        }
      }
      if (event.type === "contextmenu" && eligible(event) && !shortcutKeys("canvas.menu", bindings).includes(mouseBinding(event) || "")) consume(event);
    };
    const wheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (active?.kind === "box") { consume(event); return; }
      if (!target) return;
      const overDrawing = !!target.closest(".canvas-draw-surface");
      const capturedPan = active?.kind === "pan" && target === root;
      const hit = overDrawing
        ? document.elementsFromPoint(event.clientX, event.clientY).find(element => !element.closest(".canvas-draw-surface"))
        : target;
      const node = hit?.closest(".react-flow__node");
      const overCard = !!node && root.contains(node);
      if (!overCard && !overDrawing && !capturedPan) return;
      if (drawingPointer !== null || event.buttons & 1) { consume(event); return; }
      const zoomGesture = event.ctrlKey || event.metaKey;
      if (overCard && mode !== "pan" && !active && !zoomGesture) {
        if (event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        if (scrollCardWithWheel(event, hit!, node)) return;
      }
      const pane = root.querySelector(".react-flow__pane"); if (!pane) return;
      consume(event);
      pane.dispatchEvent(new WheelEvent("wheel", { bubbles:true,cancelable:true,view:window,clientX:event.clientX,clientY:event.clientY,screenX:event.screenX,screenY:event.screenY,deltaX:event.deltaX,deltaY:event.deltaY,deltaZ:event.deltaZ,deltaMode:event.deltaMode,ctrlKey:event.ctrlKey,shiftKey:event.shiftKey,altKey:event.altKey,metaKey:event.metaKey,button:event.button,buttons:event.buttons }));
    };
    const blur = () => { cancel(); drawingPointer = null; };
    const compatibility = ["mousedown","mouseup","click","auxclick","contextmenu","dblclick"] as const;
    root.addEventListener("pointerdown", down, true); root.addEventListener("lostpointercapture", cancel);
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
    compatibility.forEach(type => root.addEventListener(type, mouse, true)); root.addEventListener("wheel", wheel, {capture:true,passive:false});
    window.addEventListener("blur", blur); window.addEventListener("keydown", keydown, true); window.addEventListener("keyup", keyup, true);
    return () => {
      cancel(); delete root.dataset.panStarted;
      root.removeEventListener("pointerdown", down, true); root.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
      compatibility.forEach(type => root.removeEventListener(type, mouse, true)); root.removeEventListener("wheel", wheel, true);
      window.removeEventListener("blur", blur); window.removeEventListener("keydown", keydown, true); window.removeEventListener("keyup", keyup, true);
    };
  }, [bindings, canvasId, mode, flow, surface]);
  return box ? <div className="canvas-custom-selection" aria-label="框选范围" style={box}/> : null;
}
