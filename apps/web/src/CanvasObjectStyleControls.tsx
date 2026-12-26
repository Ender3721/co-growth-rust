import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bold, CircleSlash, Copy, Italic, Paintbrush, Palette, Underline } from "lucide-react";
import type { CanvasNode } from "./types";
import { commonObjectStyleKeys, normalizedObjectStyle, objectOf, type ObjectStyle, type ObjectStyleKey } from "./canvasObjects";
import { t } from "./i18n";
import { placeFloatingToolbar, type ToolbarRect } from "./contextualToolbarPlacement";
import { objectTextProtection } from "./canvasObjectToolbarTargets";
import "./canvasObjectStyleControls.css";

type Props = {
  nodes: CanvasNode[]; disabled: boolean; canPaste: boolean;
  editSessionKey?: string;
  onApply: (patch: Partial<ObjectStyle>) => void; onCopy: () => void; onPaste: () => void;
};

/** Apply valid changes immediately; incomplete number input stays local until valid. */
export function CanvasObjectStyleControls({ nodes, disabled, canPaste, editSessionKey, onApply, onCopy, onPaste }: Props) {
  const [open, setOpen] = useState(false);
  const [numberDrafts, setNumberDrafts] = useState<Partial<Record<ObjectStyleKey, string>>>({});
  const toggle = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const focusOnOpen = useRef(false);
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 600);
  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth <= 600);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (open && narrow && focusOnOpen.current) panel.current?.querySelector<HTMLElement>("input, select, button:not(:disabled)")?.focus({ preventScroll: true });
    focusOnOpen.current = false;
  }, [open, narrow]);
  const objects = nodes.map(objectOf).filter((value): value is NonNullable<typeof value> => Boolean(value));
  const keys = commonObjectStyleKeys(objects);
  const styles = objects.map(normalizedObjectStyle);
  const selectionKey = nodes.map(node => node.id).join("\n");
  useEffect(() => {
    focusOnOpen.current = false;
    setOpen(Boolean(editSessionKey) && !disabled); setNumberDrafts({});
  }, [selectionKey, disabled, editSessionKey]);
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const element = panel.current, toolbar = root.current?.closest('.canvas-layer-toolbar');
    const surface = toolbar?.closest('.react-flow');
    if (!surface) return;
    const place = () => {
      const selected = Array.from(surface.querySelectorAll<HTMLElement>('.react-flow__node')).filter(node => nodes.some(item => item.id === node.dataset.id));
      const rects = selected.map(node => node.getBoundingClientRect());
      if (!rects.length) return;
      const anchor = { left: Math.min(...rects.map(rect => rect.left)), right: Math.max(...rects.map(rect => rect.right)), top: Math.min(...rects.map(rect => rect.top)), bottom: Math.max(...rects.map(rect => rect.bottom)) };
      const bounds = surface.getBoundingClientRect(), viewport = window.visualViewport;
      const boundary = { left: Math.max(bounds.left, viewport?.offsetLeft ?? 0), top: Math.max(bounds.top, viewport?.offsetTop ?? 0), right: Math.min(bounds.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth)), bottom: Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight)) };
      element.style.maxWidth = `${Math.max(48, boundary.right - boundary.left - 16)}px`;
      element.style.maxHeight = `${Math.max(40, boundary.bottom - boundary.top - 16)}px`;
      const obstacles: ToolbarRect[] = Array.from(surface.parentElement?.querySelectorAll('.canvas-editor-toolbar, .canvas-top-notices, .canvas-left-dock, .canvas-right-dock > *, .react-flow__controls') ?? []).map(item => item.getBoundingClientRect());
      obstacles.push(...Array.from(surface.querySelectorAll<HTMLElement>('.react-flow__node')).filter(node => !nodes.some(item => item.id === node.dataset.id)).map(node => node.getBoundingClientRect()));
      if (toolbar) obstacles.unshift(toolbar.getBoundingClientRect());
      element.classList.remove('is-strip');
      let box = element.getBoundingClientRect();
      let placed = placeFloatingToolbar({ boundary, anchor, protectedRects: rects, obstacles, width: box.width, height: box.height });
      if (!placed) {
        element.classList.add('is-strip'); box = element.getBoundingClientRect();
        placed = placeFloatingToolbar({ boundary, anchor, protectedRects: rects, obstacles, width: box.width, height: box.height, gap: 4 });
      }
      if (!placed) {
        const text = objectTextProtection(selected);
        placed = placeFloatingToolbar({ boundary, anchor, protectedRects: text, obstacles, width: box.width, height: box.height, gap: 4 });
      }
      if (!placed) placed = placeFloatingToolbar({ boundary, anchor, protectedRects: objectTextProtection(selected, true), obstacles, width: box.width, height: box.height, gap: 4 });
      if (!placed) { setOpen(false); toggle.current?.focus({ preventScroll: true }); return; }
      element.style.visibility = 'visible'; element.style.left = `${placed.left}px`; element.style.top = `${placed.top}px`;
    };
    place();
    const resize = new ResizeObserver(place); resize.observe(element);
    surface.querySelectorAll('.free-text-content').forEach(item => resize.observe(item));
    document.addEventListener('selectionchange', place);
    surface.parentElement?.querySelectorAll('.canvas-editor-toolbar, .canvas-left-dock, .canvas-right-dock').forEach(item => resize.observe(item));
    const movement = new MutationObserver(place);
    if (toolbar) movement.observe(toolbar, { attributes: true, attributeFilter: ['style'] });
    const viewport = surface.querySelector('.react-flow__viewport');
    if (viewport) movement.observe(viewport, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place);
    return () => { resize.disconnect(); movement.disconnect(); document.removeEventListener('selectionchange', place); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place); };
  }, [open, narrow, selectionKey]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (editSessionKey && (event.target as Element).closest?.("[data-canvas-object-inline-editor]")) return;
      if (!root.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) { setOpen(false); setNumberDrafts({}); }
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open, editSessionKey]);
  const value = (key: ObjectStyleKey) => {
    const first = styles[0]?.[key];
    return styles.every(style => style[key] === first) ? first : undefined;
  };
  const patch = (key: ObjectStyleKey, next: string | number | boolean) => onApply({ [key]: next });
  const clearNumberDraft = (key: ObjectStyleKey) => setNumberDrafts(previous => { const next = { ...previous }; delete next[key]; return next; });
  const has = (key: ObjectStyleKey) => keys.includes(key);
  const close = () => { setOpen(false); setNumberDrafts({}); toggle.current?.focus(); };
  if (!objects.length || objects.length !== nodes.length) return null;
  const numberInput = (key: ObjectStyleKey, label: string, min: number, max: number, factor = 1, percentage = false) => {
    const current = value(key);
    return <label key={key} className={`canvas-object-number-field${percentage ? " is-percentage" : ""}`} title={t(label)}>{!percentage && <span>{t(label)}</span>}<input type="number" aria-label={t(label)} min={min} max={max} step="1"
      placeholder={t("混合")} value={numberDrafts[key] ?? (typeof current === "number" ? Math.round(current * factor * 100) / 100 : "")}
      onChange={event => {
        setNumberDrafts(previous => ({ ...previous, [key]: event.target.value }));
        if (event.target.value === "" || !event.target.validity.valid) return;
        const number = Number(event.target.value);
        if (Number.isFinite(number)) patch(key, number / factor);
      }} onBlur={() => clearNumberDraft(key)} />{percentage && <span aria-hidden="true">%</span>}</label>;
  };
  const form = open && !disabled ? <form ref={panel} data-canvas-object-style-ui className="canvas-object-style-panel is-portal" style={{ visibility: "hidden" }} role="group" aria-label={t("对象样式")}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key === "Tab" && narrow) {
        const fields = Array.from(panel.current?.querySelectorAll<HTMLElement>("input:not(:disabled), select:not(:disabled), button:not(:disabled)") ?? []).filter(field => field.getClientRects().length > 0);
        const first = fields[0], last = fields[fields.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }} onSubmit={event => {
      event.preventDefault();
    }}>
      <div className="canvas-object-style-fields">
        {has("lineStyle") && <select aria-label={t("线条样式")} value={String(value("lineStyle") ?? "")} onChange={e=>patch("lineStyle",e.target.value)}><option value="" disabled>{t("混合")}</option><option value="solid">{t("实线")}</option><option value="dashed">{t("虚线")}</option><option value="dotted">{t("点线")}</option></select>}
        {has("arrowHead") && <select aria-label={t("箭头样式")} value={String(value("arrowHead") ?? "")} onChange={e=>patch("arrowHead",e.target.value)}><option value="" disabled>{t("混合")}</option><option value="open">{t("开放箭头")}</option><option value="filled">{t("实心箭头")}</option><option value="double">{t("双向箭头")}</option><option value="none">{t("无箭头")}</option></select>}
        {([['color', '文字/线条颜色', '颜色', 'colorOpacity', '文字/线条不透明度（%）'], ['fill', '填充颜色', '填充', 'fillOpacity', '填充不透明度（%）']] as const).filter(([key]) => has(key)).map(([key, label, shortLabel, opacity, opacityLabel]) => {
          const current = value(key), color = typeof current === "string" && /^#[\da-f]{6}$/i.test(current) ? current : "#ffffff";
          return <div className="canvas-object-color-row" key={key}><div className="canvas-object-color-value"><label title={t(label)}><span>{t(shortLabel)}</span><input type="color" aria-label={t(label)} value={color} onChange={event => patch(key, event.target.value)} /></label>
            {key === "fill" && <button type="button" className="canvas-object-no-fill" aria-label={t("无填充")} title={t("无填充")} aria-pressed={current === "transparent" || current === "none"} onClick={() => patch("fill", "transparent")}><CircleSlash size={15} /></button>}
            {current === undefined && <span className="canvas-object-mixed">{t("混合")}</span>}</div>
            {has(opacity) && numberInput(opacity, opacityLabel, 0, 100, 100, true)}</div>;
        })}
        {(has("fontSize") || has("strokeWidth")) && <div className="canvas-object-type-row">
          {has("fontSize") && numberInput("fontSize", "字号", 10, 160)}
          {has("strokeWidth") && numberInput("strokeWidth", "线宽", 1, 24)}
          {has("bold") && <div className="canvas-object-font-options">{([['bold','粗体',Bold],['italic','斜体',Italic],['underline','下划线',Underline]] as const).map(([key,label,Icon]) => <button key={key} type="button"
            aria-label={t(label)} title={`${t(label)}${value(key) === undefined ? ` · ${t("混合")}` : ""}`} aria-pressed={value(key) === undefined ? "mixed" : Boolean(value(key))} onClick={() => patch(key, !value(key))}><Icon size={15}/></button>)}</div>}
        </div>}
        {(has("align") || has("verticalAlign")) && <div className="canvas-object-align-row">
        {has("align") && <select aria-label={t("文字水平对齐")} title={t("文字水平对齐")} value={String(value("align") ?? "")} onChange={event => patch("align", event.target.value)}>
          <option value="" disabled>{t("混合")}</option><option value="left">{t("左对齐")}</option><option value="center">{t("水平居中")}</option><option value="right">{t("右对齐")}</option>
        </select>}
        {has("verticalAlign") && <select aria-label={t("框内对齐")} title={t("框内对齐")} value={String(value("verticalAlign") ?? "")} onChange={event => patch("verticalAlign", event.target.value)}>
          <option value="" disabled>{t("混合")}</option><option value="top">{t("框内顶部")}</option><option value="middle">{t("框内居中")}</option><option value="bottom">{t("框内底部")}</option>
        </select>}
        </div>}
      </div>
    </form> : null;
  return <div ref={root} data-canvas-object-style-ui className="canvas-object-style-controls" onKeyDown={event => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <div className="canvas-object-style-actions">
      <button ref={toggle} type="button" aria-label={t("对象样式")} title={t("对象样式")} aria-expanded={open} disabled={disabled}
        onClick={() => { focusOnOpen.current = !open; setNumberDrafts({}); setOpen(current => !current); }}><Palette size={16} /></button>
      <button type="button" aria-label={t("复制样式")} title={t("复制样式")} disabled={disabled || nodes.length !== 1} onClick={onCopy}><Copy size={16} /></button>
      <button type="button" aria-label={t("粘贴样式")} title={t("粘贴样式")} disabled={disabled || !canPaste} onClick={() => { close(); onPaste(); }}><Paintbrush size={16} /></button>
    </div>
    {form ? createPortal(form, document.body) : null}
  </div>;
}
