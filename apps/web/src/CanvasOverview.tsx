import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useStoreApi } from "@xyflow/react";
import { createPortal } from "react-dom";
import { changeOverview, refreshOverview, useOverviewPreferences } from "./canvasOverviewPreference";
import { t } from "./i18n";
import { useCanvasDetail } from "./canvasDetailScheduler";

export const CANVAS_MIN_ZOOM = 0.05;
const FADE_WIDTH = 0.10;

// Follow every viewport change, including initial fit and the minimap. Panning
// and zooming need no React updates on individual cards.
export function CanvasZoomDisplay({ surface, notices, fixedPercent }: { surface: RefObject<HTMLDivElement | null>; notices: RefObject<HTMLDivElement | null>; fixedPercent?: number }) {
  const store = useStoreApi();
  const { overview } = useCanvasDetail(store);
  const detailOverview = useRef(overview);
  detailOverview.current = overview;
  useLayoutEffect(() => {
    if (surface.current) surface.current.dataset.renderDetail = store.getState().nodes.length >= 100 && overview ? "overview" : "reading";
  }, [store, surface, overview]);
  const {enabled: preference, percent, account, ready, answered, saving, error} = useOverviewPreferences();
  const enabled = fixedPercent !== undefined || preference;
  const full = (fixedPercent ?? percent) / 100;
  const [prompt, setPrompt] = useState(false);
  const [notice, setNotice] = useState(false);
  const lastGesture = useRef(-Infinity);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(false), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useLayoutEffect(() => {
    let checked = false, alive = true;
    const markZoom = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || !surface.current?.contains(target)) return;
      if (event.type === "wheel" || (event.type === "touchstart" && (event as TouchEvent).touches.length > 1) || target.closest(".react-flow__controls-zoomout")) lastGesture.current = performance.now();
    };
    function apply(zoom: number, previous = zoom) {
      const root = surface.current;
      if (!root) return;
      const detail = store.getState().nodes.length >= 100 && detailOverview.current ? "overview" : "reading";
      if (root.dataset.renderDetail !== detail) root.dataset.renderDetail = detail;
      root.style.setProperty("--canvas-resize-pixel", `${1 / zoom}px`);
      const progress = enabled ? Math.max(0, 1 - Math.max(0, zoom - full) / FADE_WIDTH) : 0;
      root.dataset.overview = progress === 0 ? "reading" : progress === 1 ? "full" : "fading";
      root.style.setProperty("--canvas-title-opacity", String(progress * progress * (3 - 2 * progress)));
      if (!enabled || zoom > full) {
        checked = false;
        setPrompt(false);
      } else if (fixedPercent === undefined && !checked && account && ready && !answered && previous > zoom && performance.now() - lastGesture.current < 800) {
        checked = true;
        void refreshOverview().then(ok => {
          if (alive && checked && ok && root.dataset.overview === "full") setPrompt(true);
          if (!ok) checked = false;
        });
      }
    }
    // The parent DOM ref is attached after children's layout effects.
    const frame = requestAnimationFrame(() => apply(store.getState().transform[2]));
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.transform[2] !== previous.transform[2] || state.nodes.length !== previous.nodes.length) apply(state.transform[2], previous.transform[2]);
    });
    const events = ["wheel","touchstart","click"];
    events.forEach(type => window.addEventListener(type,markZoom,{capture:true,passive:true}));
    return () => {
      alive = false; cancelAnimationFrame(frame); unsubscribe();
      events.forEach(type => window.removeEventListener(type,markZoom,true));
    };
  }, [store, surface, enabled, full, fixedPercent, account, ready, answered]);
  async function answer(disable: boolean) {
    if (await changeOverview(disable ? {enabled:false, answered:true} : {answered:true})) {
      setPrompt(false); setNotice(true);
    }
  }
  if (fixedPercent !== undefined || !notices.current) return null;
  if (notice) return createPortal(<div className="canvas-overlay-hint canvas-overlay-toast" role="status">{t("可在右侧「覆字」中调整此功能。")}</div>, notices.current);
  if (!prompt || !enabled || !account || !ready || answered) return null;
  return createPortal(<div className="canvas-overlay-hint nodrag nopan nowheel" role="region" aria-label={t("标题填充")}>
    <strong>{t("缩远时用标题填满卡片，适合你吗？")}</strong><div>
      <button disabled={saving} onClick={() => void answer(true)}>{t("我想关闭标题填充（覆字）")}</button>
      <button disabled={saving} onClick={() => void answer(false)}>{t("我觉得目前很好了")}</button>
    </div>{error && <small role="status">{t("保存失败，请重试")}</small>}
  </div>, notices.current);
}

export const CanvasOverviewTitle = memo(function CanvasOverviewTitle({ title, width = 330, height = 220 }: {
  title: string; width?: number; height?: number;
}) {
  const label = title.trim() || t("未命名卡片");
  // Estimate line count in ems. The CSS sizes against the actual card face,
  // including compact and collapsed cards, without measuring text on zoom.
  const length = Array.from(label).reduce((sum, char) => sum + (/^[\x20-\x7e]$/.test(char) ? 0.58 : 1), 0);
  const rows = Math.max(1, Math.round(Math.sqrt(length * Math.max(1, height) / (1.12 * Math.max(1, width)))));
  const style = {
    "--overview-width-fit": `${88 / Math.max(1, Math.ceil(length / rows))}cqw`,
    "--overview-height-fit": `${76 / rows}cqh`,
  } as CSSProperties;
  return <div className="canvas-overview-title" aria-hidden="true" title={label} style={style}><span>{label}</span></div>;
});
