export async function copyPlainText(text: string, container: HTMLElement) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; }
    catch { /* Embedded browsers can still support copying a selected field. */ }
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none";
  const previous = document.activeElement;
  container.append(field);
  try {
    field.select();
    if (!document.execCommand("copy")) throw new Error("clipboard_unavailable");
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
