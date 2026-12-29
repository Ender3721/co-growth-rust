import { CanvasOverviewScene, CanvasOverviewTitle } from "./CanvasOverview";
import { useMemo } from "react";
import { Background, Controls, ReactFlow, ReactFlowProvider, type Node } from "@xyflow/react";
import type { CanvasEdge, CanvasNode } from "./types";
import { t } from "./i18n";

export function CanvasReadingMap({ nodes, edges, selected, disabled, onSelect }: {
  nodes: CanvasNode[]; edges: CanvasEdge[]; selected: string; disabled: boolean; onSelect: (id: string) => void;
}) {
  const faces = useMemo(() => nodes.map(node => ({
    id: node.id, title: node.title, parentNodeId: node.parentNodeId,
    width: node.width || 320, height: node.collapsed ? 48 : node.height || 180
  })), [nodes]);
  const cards = useMemo<Node[]>(() => nodes.map((node, index) => ({
    id: node.id, position: { x: node.x, y: node.y }, selected: node.id === selected,
    style: { width: faces[index].width, height: faces[index].height },
    data: { label: <button type="button" className="canvas-preview-title-face" data-reader-node={node.id} aria-label={node.title.trim() || t("无标题")} disabled={disabled} aria-current={node.id === selected || undefined}
      onClick={() => onSelect(node.id)}><CanvasOverviewTitle id={node.id} title={node.title}/></button> }
  })), [nodes, faces, selected, disabled, onSelect]);
  const links = useMemo(() => {
    const ids = new Set(nodes.map(node => node.id));
    return edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)).map(({id, source, target}) => ({id,source,target}));
  }, [nodes, edges]);
  return <nav className="canvas-reading-map" aria-label={t("二维画布导航")}><ReactFlowProvider>
    <CanvasOverviewScene faces={faces} edges={edges}>
    <ReactFlow nodes={cards} edges={links} nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
      elementsSelectable={false} edgesFocusable={false} deleteKeyCode={null} selectionKeyCode={null} minZoom={0.01} maxZoom={2}
      fitView fitViewOptions={{ padding: 0.16, maxZoom: 1 }} onlyRenderVisibleElements proOptions={{ hideAttribution: true }}>
      <Background/><Controls showInteractive={false}/>
    </ReactFlow>
    </CanvasOverviewScene>
  </ReactFlowProvider></nav>;
}
