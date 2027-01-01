export function readBoardPreference(key: string) {
  try { return localStorage.getItem("cg.study." + key); } catch { return null; }
}
export function saveBoardPreference(key: string, value: string) {
  try { localStorage.setItem("cg.study." + key, value); } catch { /* Keep the in-memory choice. */ }
}
