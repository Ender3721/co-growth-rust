import { useId } from "react";
import { useChildToParentArrows } from "../graphArrowPreference";
import { Network } from "lucide-react";
import { t, useUiLanguage } from "../i18n";
import { compactLinkedGraphGaps, linkedGraphCurve, linkedGraphViewOffsets, linkedNodeBox, linkedNodeDiameter } from "../features/linked-layout";
import "../linkedGraph.css";

type LinkedGraphSummary = {
  title:string; node_count:number;
  preview_nodes?:Array<{id:string;title:string;x:number;y:number}>;
  preview_edges?:Array<{source:string;target:string;directed?:boolean}>;
};

export function LinkedGraphPreview({ graph }: { graph: LinkedGraphSummary }) {
  useUiLanguage();
  const arrow = useId(), reverse = useChildToParentArrows();
  const nodes = compactLinkedGraphGaps(graph.preview_nodes || []);
  const offsets = linkedGraphViewOffsets(nodes);
  const boxes = new Map(nodes.map(node => [node.id, linkedNodeBox({x: node.x, y: node.y + (offsets.get(node.id) || 0)})]));
  const radius = linkedNodeDiameter / 2, margin = radius / 2;
  const positions = [...boxes.values()];
  const left = Math.min(...positions.map(box => box.x)) - margin;
  const top = Math.min(...positions.map(box => box.y)) - margin;
  const width = Math.max(...positions.map(box => box.x + box.width)) + margin - left;
  const height = Math.max(...positions.map(box => box.y + box.height)) + margin - top;
  return <div className="canvas-project-preview linked-graph-preview" aria-label={t("{0}联图缩略图", graph.title)}>
    {nodes.length ? <svg className="linked-preview-graph" viewBox={`${left} ${top} ${width} ${height}`} aria-hidden="true">
      <defs><marker id={arrow} viewBox="0 0 12 10" refX={12} refY={5}
        markerWidth={22} markerHeight={19} markerUnits="userSpaceOnUse" orient="auto">
        <path d="M0 0 L12 5 L0 10 L2.5 5 Z" fill="var(--teal)"/>
      </marker></defs>
      {graph.preview_edges?.map((edge, index) => {
        const directed = edge.directed !== false;
        const flipped = directed && reverse;
        const from = boxes.get(flipped ? edge.target : edge.source), to = boxes.get(flipped ? edge.source : edge.target);
        return from && to && <path key={index} d={linkedGraphCurve(from, to).path}
          markerEnd={directed ? "url(#" + arrow + ")" : undefined}/>;
      })}
      {nodes.map(node => {
        const box = boxes.get(node.id)!;
        return <foreignObject key={node.id} x={box.x} y={box.y} width={box.width} height={box.height}>
          <div className="linked-preview-node" data-card-type="knowledge" title={node.title}><span>{node.title}</span></div>
        </foreignObject>;
      })}
    </svg> : <div className="canvas-preview-empty"><Network size={28}/></div>}
    <strong className="canvas-preview-count">{t("{0} 个节点", graph.node_count)}</strong>
  </div>;
}
