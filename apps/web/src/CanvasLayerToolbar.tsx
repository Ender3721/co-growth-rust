import { useStore } from "@xyflow/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignHorizontalSpaceAround, AlignVerticalSpaceAround, LayoutGrid, SquareDashed } from "lucide-react";
import type { LayerAction } from "./canvasLayers";
import type { ArrangementAction } from "./canvasArrangement";
import type { CardEnvelopeShape } from "./canvasCardEnvelope";
import { t } from "./i18n";
import { placeFloatingToolbar, type ToolbarRect } from "./contextualToolbarPlacement";
import { objectTextProtection } from "./canvasObjectToolbarTargets";
import "./canvasLayers.css";

const actions = [
  { action: "forward", label: "前移一层", Icon: ArrowUp },
  { action: "backward", label: "后移一层", Icon: ArrowDown },
  { action: "front", label: "置于顶层", Icon: ArrowUpToLine },
  { action: "back", label: "置于底层", Icon: ArrowDownToLine }
] as const;

const arrangements = [
  { action: "left", label: "左对齐", Icon: AlignStartVertical },
  { action: "center", label: "水平居中", Icon: AlignCenterVertical },
  { action: "right", label: "右对齐", Icon: AlignEndVertical },
  { action: "top", label: "顶对齐", Icon: AlignStartHorizontal },
  { action: "middle", label: "垂直居中", Icon: AlignCenterHorizontal },
  { action: "bottom", label: "底对齐", Icon: AlignEndHorizontal },
  { action: "horizontal", label: "水平等间距", Icon: AlignHorizontalSpaceAround },
  { action: "vertical", label: "垂直等间距", Icon: AlignVerticalSpaceAround }
] as const;

export function CanvasLayerToolbar({ ids, disabled, onAction, arrangementCount, onArrange, onCreateEnvelope, linkExistingEnvelope, objectStyleControls, cardActions }: {
  ids: string[]; disabled: boolean; onAction: (action: LayerAction) => void;
  arrangementCount: number; onArrange: (action: ArrangementAction) => void; objectStyleControls?: ReactNode;
  onCreateEnvelope?: (shape: CardEnvelopeShape) => void;
  linkExistingEnvelope?: boolean;
  cardActions?: {read:()=>void;edit:()=>void};
}) {
  const envelopeLabel = t(linkExistingEnvelope ? "关联所选卡片" : "创建包络");
  const nodes = useStore(state => state.nodes);
  const [x, y, zoom] = useStore(state => state.transform);
  const width = useStore(state => state.width), height = useStore(state => state.height);
  const selected = nodes.filter(node => ids.includes(node.id) && !node.hidden);
  const ref = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"arrange" | "envelope" | null>(null);
  const signature = `${x}:${y}:${zoom}`;
  const [settled, setSettled] = useState(signature);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(signature), 180);
    return () => window.clearTimeout(timer);
  }, [signature]);
  const [obstacleRevision,setObstacleRevision]=useState(0);
  useEffect(()=>{
    const root=ref.current?.closest('.react-flow')?.parentElement;
    if(!root)return;
    const observer=new ResizeObserver(()=>setObstacleRevision(value=>value+1));
    root.querySelectorAll('.canvas-editor-toolbar,.canvas-right-dock,.canvas-left-dock,.speaker-float').forEach(el=>observer.observe(el));
    return()=>observer.disconnect();
  },[ids.join("\n"), settled]);
  const selectionKey = ids.join("\n");
  useEffect(() => { setPanel(null); }, [selectionKey]);
  useEffect(() => {
    if (!panel) return;
    const close = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setPanel(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [panel]);
  const left = Math.min(...selected.map(node => node.position.x)) * zoom + x;
  const right = Math.max(...selected.map(node => node.position.x + (node.measured?.width ?? node.width ?? 0))) * zoom + x;
  const top = Math.min(...selected.map(node => node.position.y)) * zoom + y;
  const bottom = Math.max(...selected.map(node => node.position.y + (node.measured?.height ?? node.height ?? 0))) * zoom + y;
  const visible = selected.length > 0 && settled === signature && !selected.some(node => node.dragging) && width >= 152 && height >= 60 && right >= 0 && left <= width && bottom >= 0 && top <= height;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !visible) return;
    const observer = new ResizeObserver(() => setObstacleRevision(value => value + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible, selectionKey]);
  useLayoutEffect(() => {
    const element = ref.current, surface = element?.closest('.react-flow');
    if (!element || !surface || !visible) return;
    const bounds = surface.getBoundingClientRect();
    const boundary = { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom };
    const targets = Array.from(surface.querySelectorAll<HTMLElement>('.react-flow__node')).filter(node => ids.includes(node.dataset.id || ''));
    const protectedRects = targets.map(node => node.getBoundingClientRect());
    const transformControls = Array.from(surface.querySelectorAll('.canvas-object-transform button')).map(button => button.getBoundingClientRect());
    const guide = (surface.parentElement ?? surface).querySelector('.speaker-float')?.getBoundingClientRect();
    if (guide?.width && guide.height) transformControls.push(guide);
    protectedRects.push(...transformControls);
    const anchor = { left: bounds.left + left, right: bounds.left + right, top: bounds.top + top, bottom: bounds.top + bottom };
    const obstacles: ToolbarRect[] = Array.from((surface.parentElement ?? surface).querySelectorAll('.canvas-editor-toolbar, .canvas-top-notices, .canvas-left-dock, .canvas-right-dock > *, .react-flow__controls'))
      .map(item => item.getBoundingClientRect()).filter(rect => rect.width && rect.height);
    // Other cards are soft obstacles. The selected targets above are never cut
    // off by the large-canvas sampling used for ordinary background content.
    obstacles.push(...nodes.filter(node => !node.hidden && !ids.includes(node.id)).map(node => ({
      left: bounds.left + node.position.x * zoom + x, top: bounds.top + node.position.y * zoom + y,
      right: bounds.left + (node.position.x + (node.measured?.width ?? node.width ?? 0)) * zoom + x,
      bottom: bounds.top + (node.position.y + (node.measured?.height ?? node.height ?? 0)) * zoom + y
    })));
    element.classList.remove('is-compact');
    let box = element.getBoundingClientRect();
    let placed = placeFloatingToolbar({ boundary, anchor, protectedRects, obstacles, width: box.width, height: box.height });
    if (!placed) {
      element.classList.add('is-compact'); box = element.getBoundingClientRect();
      placed = placeFloatingToolbar({ boundary, anchor, protectedRects, obstacles, width: box.width, height: box.height, gap: 4 });
    }
    if (!placed) {
      // An object may fill the viewport. Its empty background can host compact
      // tools, but the actual text being edited still must remain uncovered.
      const text = [...objectTextProtection(targets), ...transformControls];
      placed = placeFloatingToolbar({ boundary, anchor, protectedRects: text, obstacles, width: box.width, height: box.height, gap: 4 });
    }
    if (!placed) placed = placeFloatingToolbar({ boundary, anchor, protectedRects: [...objectTextProtection(targets, true), ...transformControls], obstacles, width: box.width, height: box.height, gap: 4 });
    element.style.visibility = placed ? 'visible' : 'hidden';
    if (placed) { element.style.left = `${placed.left - bounds.left}px`; element.style.top = `${placed.top - bounds.top}px`; }
  }, [left, right, top, bottom, width, height, visible, panel, arrangementCount, obstacleRevision, nodes, selectionKey]);
  if (!visible) return null;
  return <div ref={ref} className="canvas-layer-toolbar nodrag nopan nowheel" role="toolbar" aria-label={cardActions?t("卡片操作"):t("图层顺序")}
    style={{ visibility: "hidden" }}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onKeyDown={event => { if (event.key === "Escape" && panel) { event.preventDefault(); event.stopPropagation(); ref.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus(); setPanel(null); } }}>
    <div className="canvas-layer-main-row">
    {cardActions&&<>
      <button className="canvas-card-action" aria-label={t("查看卡片")} onClick={cardActions.read}>{t("查看")}</button>
      <button className="canvas-card-action" aria-label={t("编辑正文")} disabled={disabled} onClick={cardActions.edit}>{t("编辑")}</button>
    </>}
    {actions.map(({ action, label, Icon }) => <button key={action} type="button" title={t(label)} aria-label={t(label)} disabled={disabled}
      onClick={() => onAction(action)}><Icon size={16}/></button>)}
    {arrangementCount > 1 && <button type="button" title={t("对齐与等间距")} aria-label={t("对齐与等间距")} aria-expanded={panel === "arrange"} disabled={disabled}
      onClick={() => setPanel(value => value === "arrange" ? null : "arrange")}><LayoutGrid size={16}/></button>}
    {onCreateEnvelope && <button type="button" title={envelopeLabel} aria-label={envelopeLabel} aria-expanded={panel === "envelope"} disabled={disabled}
      onClick={() => setPanel(value => value === "envelope" ? null : "envelope")}><SquareDashed size={16}/></button>}
    </div>
    {objectStyleControls}
    {panel === "envelope" && onCreateEnvelope && <div className="canvas-envelope-actions" role="group" aria-label={envelopeLabel}>
      <button type="button" disabled={disabled} onClick={() => { setPanel(null); onCreateEnvelope("rectangle"); }}>{t("矩形包络")}</button>
      <button type="button" disabled={disabled} onClick={() => { setPanel(null); onCreateEnvelope("contour"); }}>{t("沿卡片外缘")}</button>
    </div>}
    {panel === "arrange" && arrangementCount > 1 && <div className="canvas-arrangement-actions" role="group" aria-label={t("对齐与等间距")}>
      {arrangements.map(({ action, label, Icon }) => <button key={action} type="button" title={t(label)} aria-label={t(label)}
        disabled={disabled || (action === "horizontal" || action === "vertical") && arrangementCount < 3}
        onClick={() => { onArrange(action); setPanel(null); }}><Icon size={16}/><span>{t(label)}</span></button>)}
    </div>}
  </div>;
}
