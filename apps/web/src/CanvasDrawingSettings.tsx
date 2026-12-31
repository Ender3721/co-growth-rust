import { useLayoutEffect, useRef, useState, type RefObject, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Highlighter, PenLine, Shapes } from 'lucide-react';
import { t } from './i18n';
import { brushStyles, type Brush } from './canvasDrawing';
import type { ObjectStyle } from './canvasObjects';

const initialColors = ['#256b5b', '#202724', '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
export function CanvasDrawingSettings({ style, onStyle, autoShape, onAutoShape, pen, open, onClose, anchor }: {
  style: ObjectStyle; onStyle: (style: ObjectStyle) => void; autoShape: boolean; onAutoShape: (value: boolean) => void; pen: boolean;
  open: boolean; onClose: () => void; anchor: RefObject<HTMLDivElement | null>;
}) {
  const [brush, setBrush] = useState<Brush>('pen');
  const [colors, setColors] = useState(initialColors);
  const [selectedColor, setSelectedColor] = useState(0);
  const [editingColor, setEditingColor] = useState<number | null>(null);
  const rail = useRef<HTMLDivElement>(null), custom = useRef<HTMLDivElement>(null);
  const surface = anchor.current?.closest<HTMLElement>('.react-flow');
  useLayoutEffect(() => { if (!open) setEditingColor(null); }, [open]);
  useLayoutEffect(() => {
    if (!open || !surface || !rail.current) return;
    const dock = anchor.current?.closest<HTMLElement>('.canvas-left-dock');
    if (!dock) return;
    const toolbarElement = surface.parentElement?.querySelector('.canvas-editor-toolbar');
    const railElement = rail.current;
    const place = () => {
      const bounds = surface.getBoundingClientRect(), source = dock.getBoundingClientRect(), panel = rail.current!;
      const viewport = window.visualViewport;
      const toolbar = toolbarElement?.getBoundingClientRect();
      const top = Math.max(bounds.top, viewport?.offsetTop ?? 0, toolbar && toolbar.right > source.right ? toolbar.bottom : bounds.top) + 8;
      const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight)) - 8;
      const right = Math.min(bounds.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth)) - 8;
      panel.style.maxHeight = `${Math.max(60, bottom - top)}px`;
      const panelTop = Math.max(top, source.top);
      panel.style.height = `${Math.max(60, Math.min(source.bottom, bottom) - panelTop)}px`;
      const left = Math.min(source.right + 8, right - panel.offsetWidth);
      panel.style.left = `${left - bounds.left}px`;
      panel.style.top = `${panelTop - bounds.top}px`;
      if (custom.current) {
        const detail = custom.current, start = left + panel.offsetWidth + 8;
        detail.style.width = `${Math.max(90, Math.min(148, right - start))}px`;
        detail.style.maxHeight = `${Math.max(60, bottom - top)}px`;
        detail.style.left = `${Math.min(start, right - detail.offsetWidth) - bounds.left}px`;
        const color = panel.querySelector<HTMLElement>('[aria-expanded="true"]')?.getBoundingClientRect();
        detail.style.top = `${Math.max(top, Math.min(color?.top ?? source.top, bottom - detail.offsetHeight)) - bounds.top}px`;
      }
    };
    place();
    // Folding changes both the anchor and the measured palette. Writing panel
    // geometry in the observer itself can trigger a ResizeObserver loop in WebKit.
    let frame = 0;
    const resize = new ResizeObserver(() => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if (dock.dataset.collapsed !== "true") place();
      });
    });
    resize.observe(surface); resize.observe(dock); resize.observe(rail.current);
    if (toolbarElement) resize.observe(toolbarElement);
    if (custom.current) resize.observe(custom.current);
    window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place);
    dock.addEventListener('scroll', place);
    railElement.addEventListener('scroll', place);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place); dock.removeEventListener('scroll', place); railElement.removeEventListener('scroll', place); };
  }, [open, editingColor, surface, anchor]);
  if (!open || !surface) return null;
  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); if (editingColor !== null) { setEditingColor(null); rail.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus(); } else { onClose(); anchor.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus(); } }
  };
  return createPortal(<>
    <div ref={rail} className="canvas-drawing-settings drawing-floating-panel nodrag nopan nowheel" role="group" aria-label={t('画笔设置')} onKeyDown={keyDown} onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
      {pen && <div className="drawing-brushes">{([['pen', '普通笔', Pencil], ['marker', '记号笔', PenLine], ['highlighter', '荧光笔', Highlighter]] as const).map(([id, label, Icon]) => <button type="button" key={id} aria-label={t(label)} title={t(label)} aria-pressed={brush === id} onClick={() => { setBrush(id); onStyle({ ...style, ...brushStyles[id], lineStyle: 'solid' }); }}><Icon size={17}/></button>)}</div>}
      <div className="drawing-colors" role="group" aria-label={t('预设颜色')}>
        {colors.map((color, index) => <button type="button" key={index} className="drawing-color" style={{ '--drawing-color': color } as CSSProperties} aria-label={`${t('预设颜色')} ${index + 1}`} aria-pressed={selectedColor === index && style.color === color} aria-expanded={editingColor === index} title={t('点击颜色展开自定义，再点隐藏')} onClick={() => {
          if (selectedColor === index && style.color === color) setEditingColor(current => current === index ? null : index);
          else { setSelectedColor(index); onStyle({ ...style, color }); setEditingColor(index); }
        }} onContextMenu={event => { event.preventDefault(); setSelectedColor(index); onStyle({ ...style, color }); setEditingColor(index); }} />)}
      </div>
      {pen && <button type="button" className="drawing-auto-shape" aria-label={t('自动规整')} aria-pressed={autoShape} title={t(autoShape ? '关闭自动规整；按住Alt保留本次笔迹' : '开启自动规整圆、直线和矩形')} onClick={() => onAutoShape(!autoShape)}><Shapes size={17}/></button>}
    </div>
    {editingColor !== null && <div ref={custom} className="drawing-custom-settings drawing-floating-panel nodrag nopan nowheel" role="group" aria-label={t('自定义画笔')} onKeyDown={keyDown} onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
      <label><span>{t('自定义颜色')}</span><input type="color" aria-label={t('画笔颜色')} value={colors[editingColor]} onChange={e => { const color = e.target.value; setColors(old => old.map((value, i) => i === editingColor ? color : value)); onStyle({ ...style, color }); }}/></label>
      <label><span>{t('线宽')} <output>{style.strokeWidth}</output></span><input aria-label={t('画笔线宽')} type="range" min="1" max="24" value={style.strokeWidth} onChange={e => onStyle({ ...style, strokeWidth: Number(e.target.value) })}/></label>
      <label><span>{t('不透明度')} <output>{Math.round((style.colorOpacity ?? 1) * 100)}%</output></span><input aria-label={t('画笔不透明度')} type="range" min="5" max="100" step="5" value={(style.colorOpacity ?? 1) * 100} onChange={e => onStyle({ ...style, colorOpacity: Number(e.target.value) / 100 })}/></label>
      <svg className="drawing-ink-preview" viewBox="0 0 90 30" aria-label={t('笔迹预览')}><path d="M12 20 Q28 1 44 15 T78 10" fill="none" stroke={style.color} strokeWidth={style.strokeWidth} opacity={style.colorOpacity ?? 1} strokeLinecap="round"/></svg>
    </div>}
  </>, surface);
}
