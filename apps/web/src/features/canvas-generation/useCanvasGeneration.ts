import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createCanvasGeneration } from "./controller";
import { createGenerationActions } from "./actions";
import { canvasGenerationTransport } from "./transport";
import type { GenerationHookOptions } from "./contracts";

export function useCanvasGeneration(options: GenerationHookOptions) {
  const live = useRef(options); live.current = options;
  const rendered = useRef<object | null>(null);
  const owner = useMemo(() => {
    const identity = {}, token = options.token;
    const controller = createCanvasGeneration({ isCurrent: () => rendered.current === identity && live.current.getToken() === token,
      ports: () => live.current.ports, transport: options.transport ?? { stream: (path, body, progress, signal) => canvasGenerationTransport.stream(path, {...body, project_id:options.canvasId}, progress, signal) } });
    return { identity, controller, actions: createGenerationActions(controller, () => live.current.ports) };
  }, [options.canvasId, options.token, options.transport]);
  rendered.current = owner.identity;
  const { controller, actions } = owner;
  useLayoutEffect(() => { controller.activate(); return () => controller.dispose(); }, [controller]);
  useLayoutEffect(() => { controller.permissionsChanged(); }, [controller, options.canUseAi]);
  const status = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return useMemo(() => {
    const { activate: _activate, dispose: _dispose, subscribe: _subscribe, permissionsChanged: _permissions, ...operations } = controller;
    return { ...operations, ...actions, ...status };
  }, [controller, actions, status]);
}
