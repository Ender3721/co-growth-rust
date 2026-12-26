import { normalizedObjectStyle, type CanvasObject } from "./canvasObjects";

export function ObjectPicture({ object }: { object: CanvasObject }) {
  const { kind, points, viewWidth: w, viewHeight: h } = object;
  const style = normalizedObjectStyle(object);
  const line = points.map(p => p.join(",")).join(" ");
  const first = points[0] ?? [0, 0], last = points[points.length - 1] ?? [w, h];
  const angle = Math.atan2(last[1] - first[1], last[0] - first[0]);
  const size = Math.min(22, Math.max(w, h) / 3);
  const arrow = [last, [last[0] - size * Math.cos(angle - .5), last[1] - size * Math.sin(angle - .5)], last,
    [last[0] - size * Math.cos(angle + .5), last[1] - size * Math.sin(angle + .5)]];
  const onCanvas = ["pen","line","arrow"].includes(kind) || object.fill === "transparent" || object.fill === "none" || style.fillOpacity === 0;
  return <svg className="free-object-picture" color={object.color} data-on-canvas={onCanvas} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="画布图形">
    <g stroke="currentColor" fill={object.fill} strokeOpacity={style.colorOpacity} fillOpacity={style.fillOpacity} strokeWidth={object.strokeWidth} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={style.lineStyle === "dashed" ? "10 7" : style.lineStyle === "dotted" ? "1 7" : undefined}>
      {kind === "rectangle" && <rect x="2" y="2" width={Math.max(1,w-4)} height={Math.max(1,h-4)} rx="8" />}
      {kind === "ellipse" && <ellipse cx={w/2} cy={h/2} rx={Math.max(1,w/2-2)} ry={Math.max(1,h/2-2)} />}
      {kind === "diamond" && <polygon points={`${w/2},2 ${w-2},${h/2} ${w/2},${h-2} 2,${h/2}`} />}
      {kind === "triangle" && <polygon points={`${w/2},2 ${w-2},${h-2} 2,${h-2}`} />}
      {kind === "envelope" && <>
        <polygon fill="none" points={line} />
        <polygon className="canvas-envelope-hit" fill="none" stroke="transparent" strokeWidth={Math.max(12, object.strokeWidth)} strokeDasharray="none" points={line} />
      </>}
      {["pen","line","arrow"].includes(kind) && <polyline fill="none" points={line} />}
      {kind === "pen" && points.length === 1 && <circle cx={first[0]} cy={first[1]} r={object.strokeWidth/2} stroke="none" fill="currentColor" fillOpacity={style.colorOpacity} />}
      {kind === "arrow" && style.arrowHead !== "none" && (style.arrowHead === "filled"
        ? <polygon strokeDasharray="none" fill="currentColor" fillOpacity={style.colorOpacity} points={[arrow[1],last,arrow[3]].map(p=>p.join(",")).join(" ")} />
        : <polyline strokeDasharray="none" fill="none" points={arrow.map(p=>p.join(",")).join(" ")} />)}
      {kind === "arrow" && style.arrowHead === "double" && <polyline strokeDasharray="none" fill="none" points={[[first[0]+size*Math.cos(angle-.5),first[1]+size*Math.sin(angle-.5)],first,[first[0]+size*Math.cos(angle+.5),first[1]+size*Math.sin(angle+.5)]].map(p=>p.join(",")).join(" ")} />}
    </g>
  </svg>;
}
