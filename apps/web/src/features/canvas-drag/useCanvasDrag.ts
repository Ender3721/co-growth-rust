import { useLayoutEffect, useMemo, useRef } from "react";
import type { Node } from "@xyflow/react";
import type { CanvasDragPorts } from "./contracts";
import { createCanvasDrag } from "./controller";

export function useCanvasDrag<N extends Node>(scopeKey: string, canEdit: boolean, ports: CanvasDragPorts<N>) {
  const latest = useRef({ scopeKey, canEdit, ports }); latest.current = { scopeKey, canEdit, ports };
  const owner = useMemo(() => {
    const current = () => latest.current.ports;
    return createCanvasDrag<N>({
      read: () => ({ ...current().read(), canEdit: latest.current.scopeKey === scopeKey && latest.current.canEdit }),
      flush: () => current().flush(), history: () => current().history(), buffer: id => current().buffer(id),
      project: update => current().project(update), projectChanges: changes => current().projectChanges(changes),
      move: update => current().move(update), remove: ids => current().remove(ids), lookup: id => current().lookup(id),
      preview: nodes => current().preview(nodes), paste: (value, delta) => current().paste(value, delta),
      notice: message => current().notice(message), error: message => current().error(message)
    });
  }, [scopeKey]);
  useLayoutEffect(() => {
    owner.activate();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") owner.cancel(); };
    window.addEventListener("blur", owner.cancel); window.addEventListener("keydown", key, true); window.addEventListener("pointercancel", owner.cancel);
    return () => { owner.deactivate(); window.removeEventListener("blur", owner.cancel); window.removeEventListener("keydown", key, true); window.removeEventListener("pointercancel", owner.cancel); };
  }, [owner]);
  useLayoutEffect(() => { if (!canEdit) owner.cancel(); }, [owner, canEdit]);
  return owner;
}
