import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { readCompactLayout, writeCompactLayout } from "../../canvasCompactLayout";
import type { CanvasNode } from "../../types";
import type { CanvasLayoutPorts } from "./contracts";
import { createCanvasLayout } from "./controller";
import { loadCompactEngine } from "./compactEngine";

export function useCanvasLayout(options: { scopeKey: string; canvasId: string; initialNodes: CanvasNode[]; canEdit: boolean; reading: boolean; ports: Omit<CanvasLayoutPorts, "storeCompact"> }, loadEngine = loadCompactEngine) {
  const engine = useRef(loadEngine); engine.current = loadEngine;
  const latest = useRef(options); latest.current = options;
  const owner = useMemo(() => {
    const current = () => latest.current.ports;
    return createCanvasLayout({
      read: () => ({ ...current().read(), canEdit: options.scopeKey === latest.current.scopeKey && latest.current.canEdit }),
      measured: () => current().measured(), before: () => current().before(), after: () => current().after(),
      commit: nodes => current().commit(nodes), update: (id, patch) => current().update(id, patch),
      updateConcise: (id, bounds) => current().updateConcise(id, bounds), markEditing: () => current().markEditing(),
      dismissMenu: () => current().dismissMenu(), notice: message => current().notice(message), error: message => current().error(message),
      fit: () => current().fit(), storeCompact: value => writeCompactLayout(options.canvasId, value)
    }, readCompactLayout(options.canvasId, options.initialNodes), () => engine.current());
  }, [options.scopeKey]);
  useLayoutEffect(() => { owner.activate(); return () => owner.deactivate(); }, [owner]);
  useLayoutEffect(() => { if (!options.canEdit) owner.cancelResize(); }, [owner, options.canEdit]);
  useLayoutEffect(() => { owner.cancelResize(); }, [owner, options.reading]);
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot);
  return { ...owner, ...snapshot };
}
