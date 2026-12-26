import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import "./contextMenus.css";

export function CanvasContextMenuSurface({ x, y, label, groupOnly, children }: {
  x: number; y: number; label: string; groupOnly?: boolean; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current!;
    const place = () => {
      const bounds = element.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
      element.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
    };
    place();
    // Focus the surface without clearing the selected text behind the menu.
    element.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener("resize", place);
    return () => { observer.disconnect(); window.removeEventListener("resize", place); };
  }, [x, y]);
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).matches("input, textarea, select, [contenteditable]")) return;
    const items = [...menu.current!.querySelectorAll<HTMLElement>("button:not(:disabled), summary")].filter(item => {
      for (let parent = item.parentElement; parent && parent !== menu.current; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement && !parent.open && item !== parent.querySelector(":scope > summary")) return false;
      }
      return item.getClientRects().length > 0;
    });
    const current = items.indexOf(document.activeElement as HTMLElement);
    const index = event.key === "ArrowDown" ? (current + 1) % items.length : event.key === "ArrowUp" ? (current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length) : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    if (index >= 0) { event.preventDefault(); event.stopPropagation(); items[index]?.focus(); }
  }
  return <div ref={menu} tabIndex={-1} className={`canvas-context-menu context-menu-surface nodrag nopan${groupOnly ? " canvas-group-menu" : ""}`}
    role="menu" aria-label={label} style={{ left: x, top: y }} onContextMenu={event => event.preventDefault()} onKeyDown={navigate}>{children}</div>;
}
