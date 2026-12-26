import { useSyncExternalStore } from "react";

const key = "cg.graph.child-to-parent-arrows";
const changed = "cg-graph-arrow-preference";
let unsaved: boolean | undefined;

function read() {
  if (unsaved !== undefined) return unsaved;
  try { return window.localStorage.getItem(key) === "true"; }
  catch { return false; }
}

export function setChildToParentArrows(enabled: boolean) {
  try { window.localStorage.setItem(key, String(enabled)); unsaved = undefined; }
  catch { unsaved = enabled; }
  window.dispatchEvent(new Event(changed));
}

function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => { if (!event.key || event.key === key) notify(); };
  window.addEventListener("storage", storage);
  window.addEventListener(changed, notify);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(changed, notify); };
}

export function useChildToParentArrows() {
  return useSyncExternalStore(subscribe, read, () => false);
}
