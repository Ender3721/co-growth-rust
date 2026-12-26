import { memo } from "react";
import { CanvasOverviewTitle } from "./CanvasOverview";
import { ObjectPicture } from "./CanvasObjectPicture";
import { validDrawing } from "./canvasObjects";
import { Network } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import type { CanvasSummary } from "./types";

function GeometryPreview({ nodes, edges }: { nodes: CanvasSummary["preview_nodes"]; edges: CanvasSummary["preview_edges"] }) {
  const left = Math.min(...nodes.map(n => n.x)), top = Math.min(...nodes.map(n => n.y));
  const width = Math.max(1, ...nodes.map(n => n.x + n.width - left));
  const height = Math.max(1, ...nodes.map(n => n.y + n.height - top));
  const margin = Math.max(width, height) * .04;
  const sceneWidth = width + 2 * margin, sceneHeight = height + 2 * margin;
  const byId = new Map(nodes.map(n => [n.id, n]));
  return <div className="canvas-preview-geometry" aria-hidden="true">
    <div className="canvas-preview-scene" style={{ width: `min(100%, ${100 * sceneWidth / sceneHeight}cqh)`, aspectRatio: sceneWidth / sceneHeight }}>
      <svg className="canvas-preview-links" viewBox={`${left - margin} ${top - margin} ${sceneWidth} ${sceneHeight}`}>
        {edges.map((edge, i) => {
          const a = byId.get(edge.source), b = byId.get(edge.target);
          return a && b && <line key={i} x1={a.x+a.width/2} y1={a.y+a.height/2} x2={b.x+b.width/2} y2={b.y+b.height/2} stroke="var(--muted)" vectorEffect="non-scaling-stroke"/>;
        })}
      </svg>
      {nodes.map(n => {
        const shape = validDrawing(n.drawing);
        const drawing = shape && shape.kind !== "text";
        const w = Math.max(1, n.width), h = Math.max(1, n.height);
        const style = { left: `${100 * (n.x - left + margin) / sceneWidth}%`, top: `${100 * (n.y - top + margin) / sceneHeight}%`,
          width: `${100 * w / sceneWidth}%`, height: `${100 * h / sceneHeight}%`, transform: drawing && shape.rotation ? `rotate(${shape.rotation}deg)` : undefined };
        return <div key={n.id} className={drawing ? "canvas-preview-drawing" : "canvas-preview-title-face"} style={style} title={n.title}>
          {drawing ? <ObjectPicture object={shape}/> : <CanvasOverviewTitle title={n.title} width={w} height={h}/>}
        </div>;
      })}
    </div>
  </div>;
}

export const CanvasProjectPreview = memo(function CanvasProjectPreview({ canvas, graph = false }: { canvas: CanvasSummary; graph?: boolean }) {
  useUiLanguage();
  const nodes = canvas.preview_nodes || [];
  return <div className={`canvas-project-preview${nodes.length ? " has-real-preview" : ""}`} aria-label={graph?canvas.title+"联图缩略图":t("{0}画布缩略图", canvas.title)}>
    {nodes.length ? <GeometryPreview nodes={nodes} edges={canvas.preview_edges || []}/> : <div className="canvas-preview-empty"><Network size={23} /><span>{graph?"空白联图":t("空白画布")}</span></div>}
    <span className="canvas-preview-count">{canvas.node_count} {t("个节点")}</span>
  </div>;
});
