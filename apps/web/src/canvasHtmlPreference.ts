const STORAGE_KEY = "cg.canvas-html-embed-enabled";

/** Browser-local opt-out. Existing users keep the enhanced mode by default. */
export function readCanvasHtmlEmbedEnabled() {
  if (typeof window === "undefined") return true;
  try { return window.localStorage.getItem(STORAGE_KEY) !== "false"; }
  catch { return true; }
}

export function setCanvasHtmlEmbedEnabled(enabled: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (enabled) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, "false");
  } catch { /* Keep the current in-memory choice when browser storage is unavailable. */ }
}
