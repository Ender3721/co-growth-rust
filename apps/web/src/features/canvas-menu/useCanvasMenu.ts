import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createCanvasMenu } from "./controller";
import { createMenuBindings } from "./interaction";
import type { CanvasMenuPorts } from "./contracts";

export function useCanvasMenu(scopeKey: string, canEdit: boolean, ports: CanvasMenuPorts) {
  const latest = useRef(ports); latest.current = ports;
  const owner = useMemo(() => createCanvasMenu(), [scopeKey]);
  const bindings = useMemo(() => createMenuBindings(owner, {
    read: () => latest.current.read(), position: point => latest.current.position(point), lookup: id => latest.current.lookup(id),
    select: ids => latest.current.select(ids), flush: () => latest.current.flush(), focus: () => latest.current.focus(),
    editBody: id => latest.current.editBody(id), expand: id => latest.current.expand(id), quickCreate: event => latest.current.quickCreate(event)
  }), [owner]);
  useLayoutEffect(() => {
    owner.activate();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !owner.getSnapshot().target) return;
      event.preventDefault(); event.stopPropagation(); owner.replace(null); latest.current.focus();
    };
    window.addEventListener("keydown", dismiss, true);
    return () => { owner.deactivate(); bindings.reset(); window.removeEventListener("keydown", dismiss, true); };
  }, [owner, bindings]);
  useLayoutEffect(() => { owner.replace(null); bindings.reset(); }, [canEdit, owner, bindings]);
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot);
  return { ...owner, ...snapshot, bindings };
}
