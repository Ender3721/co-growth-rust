import { useId, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { t, useUiLanguage } from "../../i18n";

export function compactCanvasTools() {
  return window.matchMedia("(max-width: 700px), (max-height: 500px) and (pointer: coarse)").matches;
}

// Keep the editor, tools and any portalled pickers mounted. Folding is a local
// presentation change and should never republish nodes or reset the viewport.
export function CanvasToolDock({ mode, children, initiallyOpen }: {
  mode: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  useUiLanguage();
  const id = useId();
  const [collapsed, setCollapsed] = useState(() => initiallyOpen === undefined ? compactCanvasTools() : !initiallyOpen);
  const label = collapsed ? t("展开画布工具栏") : t("收起画布工具栏");
  return <div className="canvas-left-dock nodrag nopan nowheel" data-mode={mode} data-collapsed={collapsed}>
    <button type="button" className="canvas-dock-toggle" aria-label={label} title={label}
      aria-controls={id} aria-expanded={!collapsed}
      onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        const active = document.activeElement;
        if (active && (event.currentTarget.parentElement?.contains(active) ||
          active.closest(".drawing-floating-panel"))) event.currentTarget.focus({ preventScroll: true });
        setCollapsed(value => !value);
      }}>
      {collapsed ? <ChevronRight size={22}/> : <><ChevronLeft size={18}/><span>{t("收起")}</span></>}
    </button>
    <div className="canvas-dock-tools" id={id} inert={collapsed}>{children}</div>
  </div>;
}
