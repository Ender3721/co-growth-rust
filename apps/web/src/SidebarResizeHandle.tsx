import { useRef, type KeyboardEvent } from "react";
import { t, useUiLanguage } from "./i18n";

export const SIDEBAR_DEFAULT_WIDTH = 170;
export const SIDEBAR_MAX_WIDTH = 320;
export const SIDEBAR_COUNTS_WIDTH = 220;
export function clampSidebarWidth(width: number) {
  return Number.isFinite(width) ? Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_DEFAULT_WIDTH, Math.round(width))) : SIDEBAR_DEFAULT_WIDTH;
}

export function SidebarResizeHandle({ width, onChange, resetWidth = SIDEBAR_DEFAULT_WIDTH }: { width: number; resetWidth?: number; onChange: (width: number) => void }) {
  useUiLanguage();
  const drag = useRef<{ startX: number; width: number } | null>(null);
  function keyboardResize(event: KeyboardEvent<HTMLDivElement>) {
    const next = event.key === "ArrowLeft" ? width - 10 : event.key === "ArrowRight" ? width + 10
      : event.key === "Home" ? SIDEBAR_DEFAULT_WIDTH : event.key === "End" ? SIDEBAR_MAX_WIDTH : null;
    if (next === null) return;
    event.preventDefault();
    onChange(clampSidebarWidth(next));
  }
  return <div className="sidebar-resize-handle" role="separator" aria-orientation="vertical" tabIndex={0}
    aria-label={t("调整侧栏宽度")} title={t("拖拽调整侧栏宽度，双击恢复默认")}
    aria-valuemin={SIDEBAR_DEFAULT_WIDTH} aria-valuemax={SIDEBAR_MAX_WIDTH} aria-valuenow={width} aria-controls="app-sidebar"
    onKeyDown={keyboardResize} onDoubleClick={() => onChange(resetWidth)}
    onPointerDown={(event) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      drag.current = { startX: event.clientX, width };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (drag.current) onChange(clampSidebarWidth(drag.current.width + event.clientX - drag.current.startX));
    }}
    onPointerUp={(event) => {
      drag.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} />;
}
