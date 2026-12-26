import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { session } from "../../api";
import type { CanvasCollectionApi, CanvasCollectionOptions } from "./contracts";
import { createCanvasCollectionController } from "./controller";
import { canvasCollectionTransport } from "./transport";

export function useCanvasCollection(options: CanvasCollectionOptions): CanvasCollectionApi {
  const live = useRef(options); live.current = options;
  const previous = useRef({ canvasId: options.canvasId, token: options.token });
  const rendered = useRef<object | null>(null);
  const owner = useMemo(() => {
    const identity = {}, { canvasId, token } = options;
    const changedAccount = previous.current.canvasId === canvasId && previous.current.token !== token;
    const controller = createCanvasCollectionController({ canvasId, token,
      initialNodes: changedAccount ? [] : options.initialNodes,
      isCurrent: () => rendered.current === identity && (live.current.getToken?.() ?? session.token) === token,
      ports: () => live.current.ports, transport: options.transport ?? canvasCollectionTransport });
    return { identity, controller };
  }, [options.canvasId, options.token]);
  rendered.current = owner.identity;
  const { controller } = owner;
  useLayoutEffect(() => {
    previous.current = { canvasId: options.canvasId, token: options.token };
    controller.activate(); return () => controller.dispose();
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => {
    void controller.refresh();
    const focus = () => { void controller.refresh(); };
    const visible = () => { if (document.visibilityState === "visible") void controller.refresh(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visible); };
  }, [controller]);
  return useMemo(() => ({ ...snapshot, getSnapshot: controller.getSnapshot, collect: controller.collect,
    refresh: controller.refresh, replaceFromNodes: controller.replaceFromNodes }), [controller, snapshot]);
}
