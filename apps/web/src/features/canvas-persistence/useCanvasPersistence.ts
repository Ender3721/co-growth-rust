import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createCanvasPersistence } from "./controller";
import type { CanvasPersistenceHookOptions, CanvasPersistenceOperations, CanvasPersistenceStatus } from "./contracts";

export function useCanvasPersistence(options: CanvasPersistenceHookOptions): CanvasPersistenceOperations & CanvasPersistenceStatus {
  const live = useRef(options); live.current = options;
  const rendered = useRef<object | null>(null);
  const owner = useMemo(() => {
    const identity = {}, token = options.token;
    const controller = createCanvasPersistence({ detail: options.detail, initialCompact: options.initialCompact,
      isCurrent: () => rendered.current === identity && live.current.getToken() === token,
      ports: () => live.current.ports });
    return { identity, controller };
  }, [options.detail.canvas.id, options.token]);
  rendered.current = owner.identity;
  const controller = owner.controller;
  useLayoutEffect(() => { controller.activate(); return () => controller.dispose(); }, [controller]);
  const status = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { controller.observeDraft(); }, [controller, options.draft.title, options.draft.nodes, options.draft.edges]);
  const collaborative = options.collaborative;
  useEffect(() => {
    const timer = window.setInterval(controller.tick, collaborative ? 500 : 5000);
    return () => window.clearInterval(timer);
  }, [controller, collaborative]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (controller.shouldWarnOnUnload()) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [controller]);
  useLayoutEffect(() => {
    options.registerRemote?.(controller.applyRemote);
    return () => options.registerRemote?.(null);
  }, [controller, options.registerRemote]);
  useEffect(() => {
    options.registerExit?.(controller.flushBeforeExit);
    return () => options.registerExit?.(null);
  }, [controller, options.registerExit]);
  useLayoutEffect(() => {
    const inside = (target: EventTarget | null) => live.current.contains(target);
    const down = (event: PointerEvent) => { if (inside(event.target)) controller.interaction("pointer-down", event.pointerId); };
    const up = (event: PointerEvent) => controller.interaction("pointer-up", event.pointerId);
    const start = (event: CompositionEvent) => { if (inside(event.target)) controller.interaction("composition-start"); };
    const end = () => controller.interaction("composition-end");
    const draft = (event: Event) => { if (inside(event.target)) controller.interaction("draft"); };
    const blur = () => controller.interaction("blur");
    document.addEventListener("pointerdown", down, true); document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true); document.addEventListener("compositionstart", start, true);
    document.addEventListener("compositionend", end, true);
    for (const event of ["input", "change", "paste", "drop"]) document.addEventListener(event, draft, true);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", down, true); document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true); document.removeEventListener("compositionstart", start, true);
      document.removeEventListener("compositionend", end, true);
      for (const event of ["input", "change", "paste", "drop"]) document.removeEventListener(event, draft, true);
      window.removeEventListener("blur", blur);
    };
  }, [controller]);
  return useMemo(() => {
    const { subscribe: _subscribe, activate: _activate, dispose: _dispose, ...operations } = controller;
    return { ...operations, ...status };
  }, [controller, status]);
}
