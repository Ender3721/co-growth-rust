import { cameraAxes, cloudScene, orbitRadius, projectCloud, turn, type Rotation } from "./clusterCamera";
import { CardClusterSelection } from "./CardClusterSelection";
import { t, useUiLanguage } from "./i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";

export type Cluster3DPoint = {
  card_id: string;
  title: string;
  summary: string;
  x: number;
  y: number;
  z: number;
  cluster_id: number;
  cluster_label: string;
};

type ProjectedPoint = Cluster3DPoint & { screenX: number; screenY: number; depth: number; radius: number };

export type ClusterView = { rotation?: Rotation; zoom: number };

export function CardCluster3D({ viewRef, points, colors, hiddenClusters, night = false, onJumpToCard, selecting = false, selected = new Set(), onSelect }: {
  viewRef: { current: ClusterView };
  night?: boolean; hiddenClusters?: ReadonlySet<number>;
  selecting?: boolean; selected?: Set<string>; onSelect?: (ids: Set<string>) => void;
  points: Cluster3DPoint[];
  colors: Map<number, string>;
  onJumpToCard: (cardId: string) => void;
}) {
  useUiLanguage();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const projectedRef = useRef<ProjectedPoint[]>([]);
  const scene = useMemo(() => cloudScene(points), [points]);
  const dragRef = useRef({ active: false, moved: false, x: 0, y: 0 });
  const contacts = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistance = useRef(0);
  const touchZoom = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const currentDraw = useRef(draw);
  const [hovered, setHovered] = useState<ProjectedPoint | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState({ left: 12, top: 12 });
  const [zoomLabel, setZoomLabel] = useState(() => Math.round(viewRef.current.zoom * 100));
  useEffect(() => { setHovered(null); }, [points, hiddenClusters]);

  function scheduleDraw() {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      currentDraw.current();
    });
  }

  function draw() {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const theme = getComputedStyle(canvas);
    const selectedStroke = night ? "#ffffff" : theme.getPropertyValue("--accent").trim() || "#0b5c50";
    if (!night) {
      const background = context.createLinearGradient(0, 0, 0, height);
      background.addColorStop(0, theme.getPropertyValue("--panel").trim() || "#fbfdfc");
      background.addColorStop(1, theme.getPropertyValue("--surface-subtle").trim() || "#f1f6f4");
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    const { rotation, zoom } = viewRef.current;
    const axes = cameraAxes(rotation ?? scene.opening);
    // Hiding a topic never changes the pivot or scale of the remaining cards.
    const projected = projectCloud(scene, width, height, axes, zoom, touchZoom.current?.offsetHeight)
      .filter(point => !hiddenClusters?.has(point.cluster_id));
    projectedRef.current = projected;

    drawClusterHalos(context, projected, colors, night);
    drawAxes(context, height, axes, touchZoom.current?.offsetHeight || 0);

    for (const point of projected) {
      const color = colors.get(point.cluster_id) || "#8b9490";
      context.beginPath();
      context.arc(point.screenX, point.screenY, point.radius, 0, Math.PI * 2);
      context.fillStyle = color;
      const active = selected.has(point.card_id) || hovered?.card_id === point.card_id;
      context.globalAlpha = active ? 1 : Math.max(.76, Math.min(1, .91 + point.depth * .09));
      context.shadowColor = color + (night ? "c0" : "45");
      context.shadowBlur = (night ? 10 : 6) + Math.max(0, point.depth) * 4;
      context.shadowOffsetY = 2;
      context.fill();
      context.shadowColor = "transparent";
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
      context.globalAlpha = 1;
      context.lineWidth = selected.has(point.card_id) ? 3 : active ? 2 : Math.min(1.4, point.radius * .19);
      context.strokeStyle = active ? selectedStroke : night ? "#0a1634aa" : "#fff";
      context.stroke();
    }
  }

  useLayoutEffect(() => {
    currentDraw.current = draw;
    scheduleDraw();
  }, [scene, colors, hiddenClusters, night, hovered?.card_id, selected]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(scheduleDraw);
    observer.observe(stage);
    if (touchZoom.current) observer.observe(touchZoom.current);
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      stage.removeEventListener("wheel", wheel);
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, []);

  function pointAt(clientX: number, clientY: number) {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    return [...projectedRef.current].reverse().find((point) => Math.hypot(point.screenX - x, point.screenY - y) <= point.radius + 5) || null;
  }

  function updateHover(clientX: number, clientY: number) {
    const stage = stageRef.current;
    if (!stage) return;
    const point = pointAt(clientX, clientY);
    setHovered((current) => current?.card_id === point?.card_id ? current : point);
    if (point) {
      const bounds = stage.getBoundingClientRect();
      setTooltipPosition({
        left: Math.max(12, Math.min(bounds.width - 330, clientX - bounds.left + 16)),
        top: Math.max(12, Math.min(bounds.height - 150, clientY - bounds.top + 16))
      });
    }
  }

  function distance() {
    const [a, b] = contacts.current.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    setHovered(null);
    contacts.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pinchDistance.current = distance();
    dragRef.current = { active: true, moved: contacts.current.size > 1, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag.active) { updateHover(event.clientX, event.clientY); return; }
    if (!contacts.current.has(event.pointerId)) return;
    contacts.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (contacts.current.size > 1) {
      const next = distance();
      if (pinchDistance.current > 0 && next > 0) changeZoom(viewRef.current.zoom * next / pinchDistance.current);
      pinchDistance.current = next;
      return;
    }
    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(deltaX, deltaY) <= (event.pointerType === "touch" ? 5 : 2)) return;
    drag.moved = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const canvas = event.currentTarget;
    const radius = orbitRadius(canvas.clientWidth, canvas.clientHeight, touchZoom.current?.offsetHeight);
    const view = viewRef.current;
    view.rotation = turn(view.rotation ?? scene.opening, deltaX, deltaY, Math.max(72, radius * view.zoom));
    scheduleDraw();
  }

  function endPointer(event: PointerEvent<HTMLCanvasElement>) {
    if (!contacts.current.has(event.pointerId)) return;
    if (event.type === "pointerup" && contacts.current.size === 1) pointerMove(event);
    contacts.current.delete(event.pointerId);
    pinchDistance.current = distance();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const [remaining] = contacts.current.values();
    if (remaining) {
      // Continue rotating from the remaining finger without treating its release as a tap.
      dragRef.current = { active: true, moved: true, ...remaining };
      return;
    }
    const drag = dragRef.current;
    drag.active = false;
    if (event.type === "pointerup" && !drag.moved) {
      const point = pointAt(event.clientX, event.clientY);
      if (point) onJumpToCard(point.card_id);
    }
  }

  function wheel(event: WheelEvent) {
    event.preventDefault();
    changeZoom(viewRef.current.zoom * Math.exp(-event.deltaY * .0012));
  }

  function changeZoom(value: number) {
    const next = Math.max(.55, Math.min(4, value));
    viewRef.current.zoom = next;
    setZoomLabel(Math.round(next * 100));
    setHovered(null);
    scheduleDraw();
  }

  function resetView() {
    viewRef.current = { zoom: 1 };
    setZoomLabel(100);
    setHovered(null);
    scheduleDraw();
  }

  return <div ref={stageRef} className="card-cluster-stage card-cluster-stage-3d" onMouseLeave={() => setHovered(null)}>
    <canvas ref={canvasRef} aria-label={t("知识卡片三维聚类图")} onPointerDown={pointerDown} onPointerMove={pointerMove}
      onPointerUp={endPointer} onPointerCancel={endPointer} onLostPointerCapture={endPointer} />
    {selecting && onSelect && <CardClusterSelection selected={selected} onSelect={onSelect} getPoints={() => projectedRef.current.map(point => ({ id: point.card_id, x: point.screenX, y: point.screenY }))} />}
    {!selecting && hovered && <div className="card-cluster-tooltip" style={tooltipPosition}><span>{hovered.cluster_label}</span><strong>{hovered.title}</strong><p>{hovered.summary}</p><small>{t("点击定位到这张卡片")}</small></div>}
    <button className="card-cluster-reset-3d" onClick={resetView}>{t("复位视角")}</button>
    <div ref={touchZoom} className="card-cluster-touch-zoom">
      <button type="button" aria-label={t("缩小")} disabled={zoomLabel <= 55} onClick={() => changeZoom(viewRef.current.zoom / 1.25)}>−</button>
      <output>{zoomLabel}%</output>
      <button type="button" aria-label={t("放大")} disabled={zoomLabel >= 400} onClick={() => changeZoom(viewRef.current.zoom * 1.25)}>+</button>
    </div>
    <div className="card-cluster-zoom-hint">{t(selecting ? "拖动框选 · 滚轮缩放 ·" : "拖拽旋转 · 滚轮缩放 ·")}{zoomLabel}%</div>
  </div>;
}

function drawClusterHalos(context: CanvasRenderingContext2D, points: ProjectedPoint[], colors: Map<number, string>, night: boolean) {
  const groups = new Map<number, ProjectedPoint[]>();
  for (const point of points) {
    const group = groups.get(point.cluster_id);
    if (group) group.push(point);
    else groups.set(point.cluster_id, [point]);
  }
  for (const [clusterId, clusterPoints] of groups) {
    const x = clusterPoints.reduce((sum, point) => sum + point.screenX, 0) / clusterPoints.length;
    const y = clusterPoints.reduce((sum, point) => sum + point.screenY, 0) / clusterPoints.length;
    const extent = clusterPoints.reduce((max, p) => Math.max(max, Math.hypot(p.screenX - x, p.screenY - y)), 0);
    const spread = Math.max(54, Math.min(night ? 225 : 165, 34 + extent * .72));
    const color = colors.get(clusterId) || "#8b9490";
    const glow = context.createRadialGradient(x, y, 0, x, y, spread);
    glow.addColorStop(0, color + (night ? "45" : "20"));
    glow.addColorStop(.48, color + (night ? "1f" : "10"));
    glow.addColorStop(1, `${color}00`);
    context.fillStyle = glow;
    context.fillRect(x - spread, y - spread, spread * 2, spread * 2);
  }
}

function drawAxes(context: CanvasRenderingContext2D, height: number, axes: ReturnType<typeof cameraAxes>, controls: number) {
  const origin = { x: 48, y: height - Math.max(72, controls + 38) };
  const colors = { x: "#d45d4c", y: "#26866d", z: "#397bb3" };
  context.save();
  context.font = "700 10px system-ui, sans-serif";
  context.lineCap = "round";
  for (const key of ["x", "y", "z"] as const) {
    const dx = axes.right[key] * 25, dy = -axes.up[key] * 25;
    const axis = { color: colors[key], label: key.toUpperCase(), end: { x: origin.x + dx, y: origin.y + dy } };
    // An axis pointing at us should shorten smoothly instead of flipping 180°.
    context.globalAlpha = Math.min(1, Math.hypot(dx, dy) / 12);
    context.beginPath();
    context.moveTo(origin.x, origin.y);
    context.lineTo(axis.end.x, axis.end.y);
    context.lineWidth = 2;
    context.strokeStyle = axis.color;
    context.stroke();
    context.fillStyle = axis.color;
    context.fillText(axis.label, axis.end.x + (axis.end.x >= origin.x ? 4 : -10), axis.end.y + (axis.end.y >= origin.y ? 10 : -3));
  }
  context.globalAlpha = 1;
  context.beginPath();
  context.arc(origin.x, origin.y, 2.5, 0, Math.PI * 2);
  context.fillStyle = "#71807a";
  context.fill();
  context.restore();
}
