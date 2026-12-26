import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { useReactFlow, useViewport } from "@xyflow/react";
import type { CanvasPeer, CollaborationState } from "./CanvasCollaboration";
import "./canvasCollaboration.css";

const empty: CanvasPeer[] = [], noSubscribe = () => () => {}, readEmpty = () => empty;
export function CanvasPeerCursors({ value, canvasId, surface }: { value?: CollaborationState; canvasId: string; surface: RefObject<HTMLDivElement | null> }) {
  const store = value?.canvasId === canvasId ? value.cursors : undefined;
  const peers = useSyncExternalStore(store?.subscribe || noSubscribe, store?.read || readEmpty);
  const flow = useReactFlow(), viewport = useViewport();
  const previousViewport = useRef(viewport);
  const animate = previousViewport.current.x === viewport.x && previousViewport.current.y === viewport.y && previousViewport.current.zoom === viewport.zoom;
  previousViewport.current = viewport;
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const root = surface.current;
    if (!root || !store) return;
    const clear = () => { lastPoint.current = null; store.point(canvasId, null); };
    const move = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.pointerType === "touch" || target?.closest(".canvas-left-dock,.react-flow__controls,.react-flow__minimap,button,[role=menu]")) { clear(); return; }
      lastPoint.current = { x: event.clientX, y: event.clientY };
      store.point(canvasId, flow.screenToFlowPosition(lastPoint.current));
    };
    root.addEventListener("pointermove", move, true); root.addEventListener("pointerleave", clear);
    window.addEventListener("blur", clear); document.addEventListener("visibilitychange", clear);
    return () => {
      clear(); root.removeEventListener("pointermove", move, true); root.removeEventListener("pointerleave", clear);
      window.removeEventListener("blur", clear); document.removeEventListener("visibilitychange", clear);
    };
  }, [canvasId, flow, store, surface]);
  useEffect(() => {
    if (lastPoint.current && store) store.point(canvasId, flow.screenToFlowPosition(lastPoint.current));
  }, [canvasId, store, flow, viewport.x, viewport.y, viewport.zoom]);
  return <div className="canvas-peer-cursors" aria-hidden="true">
    {(store?.canvasId === canvasId ? peers : empty).slice(0, 30).filter(peer => peer.cursor && Number.isFinite(peer.cursor.x) && Number.isFinite(peer.cursor.y)).map(peer => {
      const hue = Array.from(peer.id).reduce((n, char) => (n * 31 + char.charCodeAt(0)) % 360, 0);
      return <div key={peer.id} className="canvas-peer-cursor" data-peer-id={peer.id}
        style={{ left: peer.cursor!.x * viewport.zoom + viewport.x, top: peer.cursor!.y * viewport.zoom + viewport.y, color: `hsl(${hue} 65% 36%)`, transition: animate ? "left 180ms linear, top 180ms linear" : "none" }}>
        <svg width="20" height="24" viewBox="0 0 20 24"><path d="M2 2 17 13 10 14 7 21Z" fill="currentColor" stroke="white" strokeWidth="1.5" /></svg>
        <span>{peer.display_name}</span>
      </div>;
    })}
  </div>;
}
