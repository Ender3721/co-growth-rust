import { t, useUiLanguage } from "./i18n";
import { useRef, useState } from "react";
import { useViewport } from "@xyflow/react";
import { SketchEditor, type SketchReference } from "./SketchEditor";
import { movedSketchPosition, sketchPosition, type SketchPosition } from "./sketch";
import type { CanvasMedia } from "./types";

export function CanvasSketch({ item, reference, index, cardWidth, readOnly, onChange, onActivity, onRemove }: {
  item: CanvasMedia; reference: SketchReference; index: number; cardWidth: number; readOnly: boolean;
  onChange: (item: CanvasMedia) => void; onActivity: () => void; onRemove: () => void;
}) {
  useUiLanguage();
  const { zoom } = useViewport();
  const [draft, setDraft] = useState<SketchPosition | null>(null);
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ id: number; clientX: number; clientY: number; start: SketchPosition; zoom: number } | null>(null);
  const position = draft || sketchPosition(item, index, cardWidth);
  return <aside className="canvas-sketch nodrag nopan nowheel" style={{ left: position.x, top: position.y }} aria-label={t("草图：{0}", item.title)} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    <div className="canvas-sketch-heading">
      <button type="button" className="sketch-drag-handle" disabled={readOnly} aria-label={t("拖动草图：{0}", item.title)} title={t("拖动定位点移动草图；方向键微调，Shift 加速")}
        onPointerDown={event => {
          if (readOnly || event.button !== 0) return;
          event.stopPropagation(); event.preventDefault(); event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, start: position, zoom };
          onActivity();
        }}
        onPointerMove={event => {
          const value = drag.current;
          if (!value || value.id !== event.pointerId) return;
          setDraft(movedSketchPosition(value.start, event.clientX - value.clientX, event.clientY - value.clientY, value.zoom));
          onActivity();
        }}
        onPointerUp={event => {
          const value = drag.current;
          if (!value || value.id !== event.pointerId) return;
          drag.current = null;
          onChange({ ...item, sketchPosition: movedSketchPosition(value.start, event.clientX - value.clientX, event.clientY - value.clientY, value.zoom) });
          setDraft(null); event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { drag.current = null; setDraft(null); }}
        onLostPointerCapture={() => { drag.current = null; setDraft(null); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (readOnly || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault(); const step = event.shiftKey ? 20 : 2;
          onChange({ ...item, sketchPosition: movedSketchPosition(position, event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0, event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0, 1) });
        }}>⠿</button>
      <strong>{item.title}</strong><span>{t("附于卡片")}</span>
    </div>
    <button type="button" className="canvas-sketch-preview" disabled={readOnly} onClick={() => setEditing(true)} aria-label={t("编辑草图：{0}", item.title)}><img src={item.url} alt={item.title} draggable={false} /></button>
    {!readOnly && <div className="canvas-sketch-actions"><button type="button" onClick={() => setEditing(true)}>{t("编辑")}</button><button type="button" onClick={() => onChange({ ...item, sketchPosition: undefined })}>{t("贴回卡片右侧")}</button><button type="button" onClick={onRemove}>{t("删除")}</button></div>}
    {editing && !readOnly && <SketchEditor reference={reference} item={item} onClose={() => setEditing(false)} onSave={value => { onChange(value); setEditing(false); }} />}
  </aside>;
}
