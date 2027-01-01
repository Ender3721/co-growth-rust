import { memo, useEffect, useRef, useState } from "react";
import { GraphPreviewLinks } from "./GraphPreviewLinks";
import { CanvasOverviewScene, CanvasOverviewTitle } from "./CanvasOverview";
import { ObjectPicture } from "./CanvasObjectPicture";
import { validDrawing } from "./canvasObjects";
import { Network } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import type { CanvasSummary } from "./types";

type PreviewData = Pick<CanvasSummary, "title" | "node_count" | "preview_nodes" | "preview_edges">;
function GeometryPreview({ nodes, edges, labels }: {
  nodes: PreviewData["preview_nodes"]; edges: PreviewData["preview_edges"]; labels: boolean;
}) {
  const left = Math.min(...nodes.map(n => n.x)), top = Math.min(...nodes.map(n => n.y));
  const width = Math.max(1, ...nodes.map(n => n.x + n.width - left));
  const height = Math.max(1, ...nodes.map(n => n.y + n.height - top));
  const margin = Math.max(width, height) * .04;
  const sceneWidth = width + 2 * margin, sceneHeight = height + 2 * margin;
  const byId = new Map(nodes.map((n,i) => [n.id, i]));
  const lines: [number,number,boolean][] = [];
  for (const edge of edges) {
    const a=byId.get(edge.source), b=byId.get(edge.target);
    if (a!==undefined && b!==undefined) lines.push([a,b,edge.directed!==false]);
  }
  // The preview contract carries ancestry through preview_edges only.
  const faces = nodes.flatMap(({ id, title, width, height, drawing }) => {
    const shape = validDrawing(drawing);
    return shape && shape.kind !== "text" ? [] : [{ id, title, width, height }];
  });
  return <CanvasOverviewScene faces={faces} edges={edges} sceneWidth={sceneWidth}>
    <div className="canvas-preview-geometry" aria-hidden="true">
    <div className="canvas-preview-scene" style={{ width: `min(100%, ${100 * sceneWidth / sceneHeight}cqh)`, aspectRatio: sceneWidth / sceneHeight }}>
      <svg className="canvas-preview-links" viewBox={`${left - margin} ${top - margin} ${sceneWidth} ${sceneHeight}`}>
        <GraphPreviewLinks nodes={nodes.map(n=>[n.x,n.y,n.width,n.height])} edges={lines}/>
      </svg>
      {nodes.map(n => {
        const shape = validDrawing(n.drawing);
        const drawing = shape && shape.kind !== "text";
        const w = Math.max(1, n.width), h = Math.max(1, n.height);
        const style = { left: `${100 * (n.x - left + margin) / sceneWidth}%`, top: `${100 * (n.y - top + margin) / sceneHeight}%`,
          width: `${100 * w / sceneWidth}%`, height: `${100 * h / sceneHeight}%`, transform: drawing && shape.rotation ? `rotate(${shape.rotation}deg)` : undefined };
        return <div key={n.id} className={drawing ? "canvas-preview-drawing" : "canvas-preview-title-face"} style={style} title={n.title}>
          {drawing ? <ObjectPicture object={shape}/> : labels ? <CanvasOverviewTitle id={n.id} title={n.title}/> :
            <div className="canvas-overview-title" aria-hidden="true"/>}
        </div>;
      })}
    </div>
    </div>
  </CanvasOverviewScene>;
}

// Keep titles, counts and buttons in the document. Only the nearby diagrams
// need a scene, a font observer and one layout subscription per visible node.
const previewTargets = new WeakMap<Element, (visible: boolean) => void>();
let viewport: IntersectionObserver | undefined;
function useVisiblePreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    viewport ??= new IntersectionObserver(entries => {
      for (const entry of entries) previewTargets.get(entry.target)?.(entry.isIntersecting);
    }, {rootMargin: "240px 0px"});
    previewTargets.set(element, setVisible);
    viewport.observe(element);
    return () => {
      viewport?.unobserve(element);
      previewTargets.delete(element);
    };
  }, []);
  return {ref, visible};
}

export const CanvasProjectPreview = memo(function CanvasProjectPreview({ canvas, graph = false, file }: {
  canvas: PreviewData | CanvasSummary; graph?: boolean; file?: {labels: boolean};
}) {
  useUiLanguage();
  const {ref, visible} = useVisiblePreview();
  const nodes = canvas.preview_nodes || [];
  const label = file ? t("{0}图结构缩略图", canvas.title) : graph ? t("{0}联图缩略图", canvas.title) : t("{0}画布缩略图", canvas.title);
  return <div ref={ref} className={`canvas-project-preview${nodes.length ? " has-real-preview" : ""}${file ? " cg-structure" : ""}`}
    role={file ? "img" : undefined} aria-label={label}>
    {nodes.length ? visible && <GeometryPreview nodes={nodes} edges={canvas.preview_edges || []} labels={file?.labels ?? true}/> : <div className="canvas-preview-empty"><Network size={23} /><span>{file?t("空白图文档"):graph?t("空白联图"):t("空白画布")}</span></div>}
    <span className="canvas-preview-count">{canvas.node_count} {t("个节点")}</span>
  </div>;
});
