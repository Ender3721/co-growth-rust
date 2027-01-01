import { useRef, useState, type PointerEvent } from "react";

export type SelectionPoint = { id: string; x: number; y: number };
export function CardClusterSelection({ getPoints, selected, onSelect }: {
  getPoints: () => SelectionPoint[]; selected: Set<string>; onSelect: (ids: Set<string>) => void;
}) {
  const drag = useRef<{ pointer: number; x: number; y: number; points: SelectionPoint[]; base: Set<string> } | null>(null);
  const [rect, setRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  function position(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }
  return <div className="card-cluster-selection" aria-label="框选卡片区域"
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault(); const point = position(event);
      drag.current = { pointer: event.pointerId, ...point, points: getPoints(), base: event.shiftKey || event.ctrlKey || event.metaKey ? new Set(selected) : new Set() };
      event.currentTarget.setPointerCapture(event.pointerId); setRect({ ...point, width: 0, height: 0 });
    }}
    onPointerMove={event => { const start = drag.current; if (!start || start.pointer !== event.pointerId) return; const point = position(event); setRect({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) }); }}
    onPointerUp={event => {
      const start = drag.current; if (!start || start.pointer !== event.pointerId) return;
      const point = position(event), bounds = event.currentTarget.getBoundingClientRect(), next = new Set(start.base);
      const click = Math.hypot(point.x - start.x, point.y - start.y) < 4;
      const visible = start.points.filter(p => p.x >= 0 && p.x <= bounds.width && p.y >= 0 && p.y <= bounds.height);
      const hits = click ? visible.filter(p => Math.hypot(p.x - point.x, p.y - point.y) < 16).sort((a,b) => Math.hypot(a.x-point.x,a.y-point.y)-Math.hypot(b.x-point.x,b.y-point.y)).slice(0,1)
        : visible.filter(p => p.x >= Math.min(start.x,point.x) && p.x <= Math.max(start.x,point.x) && p.y >= Math.min(start.y,point.y) && p.y <= Math.max(start.y,point.y));
      for (const hit of hits) { if (click && next.has(hit.id)) next.delete(hit.id); else next.add(hit.id); }
      drag.current = null; setRect(null); event.currentTarget.releasePointerCapture(event.pointerId); onSelect(next);
    }} onPointerCancel={() => { drag.current = null; setRect(null); }} onLostPointerCapture={() => { drag.current = null; setRect(null); }}>
    {rect && <div className="card-cluster-selection-box" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }} />}
  </div>;
}
