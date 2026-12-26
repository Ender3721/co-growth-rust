import { CanvasOverviewTitle } from "./CanvasOverview";
import { useMemo } from "react";
import { Background, Controls, ReactFlow, ReactFlowProvider, type Node } from "@xyflow/react";
import type { CanvasEdge, CanvasNode } from "./types";
import { t } from "./i18n";

export function CanvasReadingMap({ nodes, edges, selected, disabled, onSelect }: {
  nodes: CanvasNode[]; edges: CanvasEdge[]; selected: string; disabled: boolean; onSelect: (id: string) => void;
}) {
  const cards = useMemo<Node[]>(() => nodes.map(node => ({
    id: node.id, position: { x: node.x, y: node.y }, selected: node.id === selected,
    style: { width: node.width || 320, height: node.collapsed ? 48 : node.height || 180 },
    data: { label: <button type="button" className="canvas-preview-title-face" data-reader-node={node.id} aria-label={node.title.trim() || t("无标题")} disabled={disabled} aria-current={node.id === selected || undefined}
      onClick={() => onSelect(node.id)}><CanvasOverviewTitle title={node.title} width={node.width || 320} height={node.collapsed ? 48 : node.height || 180}/></button> }
  })), [nodes, selected, disabled, onSelect]);
  const links = useMemo(() => {
    const ids = new Set(nodes.map(node => node.id));
    return edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)).map(({id, source, target}) => ({id,source,target}));
  }, [nodes, edges]);
  return <nav className="canvas-reading-map" aria-label={t("二维画布导航")}><ReactFlowProvider>
    <ReactFlow nodes={cards} edges={links} nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
      elementsSelectable={false} edgesFocusable={false} deleteKeyCode={null} selectionKeyCode={null} minZoom={0.01} maxZoom={2}
      fitView fitViewOptions={{ padding: 0.16, maxZoom: 1 }} onlyRenderVisibleElements proOptions={{ hideAttribution: true }}>
      <Background/><Controls showInteractive={false}/>
    </ReactFlow>
  </ReactFlowProvider></nav>;
}
