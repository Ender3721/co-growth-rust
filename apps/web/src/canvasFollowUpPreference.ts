const STORAGE_KEY = 'cg.canvas-follow-up-multi-turn';
let fallback = false;

/** Like the HTML option, this browser preference takes effect on the next question. */
export function readCanvasMultiTurnEnabled() {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(STORAGE_KEY) === 'true'; }
  catch { return fallback; }
}
export function setCanvasMultiTurnEnabled(enabled: boolean) {
  fallback = enabled;
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(STORAGE_KEY, String(enabled)); }
  catch { /* Retain the choice for this page session when storage is unavailable. */ }
}
