import { memo, type ReactNode } from "react";
import { CanvasOverviewTitle } from "./CanvasOverview";
import { ObjectPicture } from "./CanvasObjectPicture";
import { validDrawing } from "./canvasObjects";
import { Network } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import type { CanvasSummary } from "./types";

type PreviewData = Pick<CanvasSummary, "title" | "node_count" | "preview_nodes" | "preview_edges">;
function GeometryPreview({ nodes, edges, links, labels }: {
  nodes: PreviewData["preview_nodes"]; edges: PreviewData["preview_edges"]; links?: ReactNode; labels: boolean;
}) {
  const left = Math.min(...nodes.map(n => n.x)), top = Math.min(...nodes.map(n => n.y));
  const width = Math.max(1, ...nodes.map(n => n.x + n.width - left));
  const height = Math.max(1, ...nodes.map(n => n.y + n.height - top));
  const margin = Math.max(width, height) * .04;
  const sceneWidth = width + 2 * margin, sceneHeight = height + 2 * margin;
  const byId = new Map(links ? [] : nodes.map(n => [n.id, n]));
  return <div className="canvas-preview-geometry" aria-hidden="true">
    <div className="canvas-preview-scene" style={{ width: `min(100%, ${100 * sceneWidth / sceneHeight}cqh)`, aspectRatio: sceneWidth / sceneHeight }}>
      <svg className="canvas-preview-links" viewBox={`${left - margin} ${top - margin} ${sceneWidth} ${sceneHeight}`}>
        {links ?? edges.map((edge, i) => {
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
          {drawing ? <ObjectPicture object={shape}/> : labels ? <CanvasOverviewTitle title={n.title} width={w} height={h}/> :
            <div className="canvas-overview-title" aria-hidden="true"/>}
        </div>;
      })}
    </div>
  </div>;
}

export const CanvasProjectPreview = memo(function CanvasProjectPreview({ canvas, graph = false, file }: {
  canvas: PreviewData | CanvasSummary; graph?: boolean; file?: {links: ReactNode; labels: boolean};
}) {
  useUiLanguage();
  const nodes = canvas.preview_nodes || [];
  const label = file ? t("{0}图结构缩略图", canvas.title) : graph ? t("{0}联图缩略图", canvas.title) : t("{0}画布缩略图", canvas.title);
  return <div className={`canvas-project-preview${nodes.length ? " has-real-preview" : ""}${file ? " cg-structure" : ""}`}
    role={file ? "img" : undefined} aria-label={label}>
    {nodes.length ? <GeometryPreview nodes={nodes} edges={canvas.preview_edges || []} links={file?.links} labels={file?.labels ?? true}/> : <div className="canvas-preview-empty"><Network size={23} /><span>{graph?t("空白联图"):t("空白画布")}</span></div>}
    <span className="canvas-preview-count">{canvas.node_count} {t("个节点")}</span>
  </div>;
});
