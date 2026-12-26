import { useLayoutEffect, useMemo, useRef } from "react";
import { useStoreApi, type Viewport } from "@xyflow/react";
import { apiServerIdentity, session } from "./api";

function accountId(): string | null {
  try {
    if (!session.token) return "guest";
    const user = JSON.parse(localStorage.getItem("cg.user") || "null");
    return typeof user?.id === "string" && user.id ? user.id : null;
  } catch { return null; }
}

function validViewport(value: unknown, minZoom: number, maxZoom: number): value is Viewport {
  if (!value || typeof value !== "object") return false;
  const { x, y, zoom } = value as Viewport;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(zoom)
    && Math.abs(x) <= 1e9 && Math.abs(y) <= 1e9 && zoom >= minZoom && zoom <= maxZoom;
}

function readViewport(key: string | null, minZoom: number, maxZoom: number): Viewport | undefined {
  if (!key) return;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "null");
    if (validViewport(value, minZoom, maxZoom)) return { x: value.x, y: value.y, zoom: value.zoom };
  } catch { /* Unavailable storage or invalid data falls back to the initial overview. */ }
}

/** Personal device preference, separate from the shared canvas document/history. */
export function useCanvasViewportMemory(canvasId: string, minZoom: number, maxZoom: number) {
  const account = accountId(), token = session.token;
  const key = account ? `cg.canvas-viewport.v1:${[apiServerIdentity, account, canvasId].map(encodeURIComponent).join(":")}` : null;
  const memory = useMemo(() => {
    let latest: Viewport | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    const record = {
      active: false,
      initial: readViewport(key, minZoom, maxZoom),
      flush() {
        clearTimeout(timer); timer = undefined;
        if (!key || !latest) return;
        try { localStorage.setItem(key, JSON.stringify(latest)); } catch { /* Storage must never block navigation. */ }
      },
      observe(viewport: Viewport) {
        if (!record.active || session.token !== token || accountId() !== account || !validViewport(viewport, minZoom, maxZoom)) return;
        latest = { x: viewport.x, y: viewport.y, zoom: viewport.zoom };
        clearTimeout(timer); timer = setTimeout(record.flush, 250);
      }
    };
    return record;
  }, [key, token, account, minZoom, maxZoom]);
  useLayoutEffect(() => {
    memory.active = true;
    const hidden = () => { if (document.visibilityState === "hidden") memory.flush(); };
    window.addEventListener("pagehide", memory.flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      memory.active = false;
      memory.flush();
      window.removeEventListener("pagehide", memory.flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [memory]);
  return { initial: memory.initial, observe: memory.observe };
}

/** Store subscription also captures minimap, middle-button pan and programmatic positioning. */
export function CanvasViewportRecorder({ observe }: { observe: (viewport: Viewport) => void }) {
  const store = useStoreApi();
  const callback = useRef(observe); callback.current = observe;
  useLayoutEffect(() => store.subscribe((state, previous) => {
    const [x, y, zoom] = state.transform;
    if (x !== previous.transform[0] || y !== previous.transform[1] || zoom !== previous.transform[2]) callback.current({ x, y, zoom });
  }), [store]);
  return null;
}
