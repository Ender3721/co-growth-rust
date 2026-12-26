import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { CanvasSelectionApi, CanvasSelectionOptions } from "./contracts";
import { createCanvasSelectionController } from "./controller";

export function useCanvasSelection({ scopeKey, expandGroup }: CanvasSelectionOptions): CanvasSelectionApi {
  const expansion = useRef(expandGroup);
  useLayoutEffect(() => { expansion.current = expandGroup; }, [expandGroup]);
  const controller = useMemo(() => createCanvasSelectionController({ expandGroup: ids => expansion.current(ids) }), [scopeKey]);
  useLayoutEffect(() => {
    controller.activate();
    return () => controller.deactivate();
  }, [controller]);
  useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return controller.api;
}
