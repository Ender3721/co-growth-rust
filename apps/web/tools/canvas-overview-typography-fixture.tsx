import { createRoot } from "react-dom/client";
import { KnowledgeCanvas } from "../src/KnowledgeCanvas";
import { CanvasReadingMap } from "../src/CanvasReadingMap";
import { CanvasProjectPreview } from "../src/CanvasProjectPreview";
import { overviewFamilies } from "../src/canvasOverviewTypography";
import type { CanvasNode, CanvasEdge } from "../src/types";
import "../src/styles.css";
import "../src/skin.css";

const root = createRoot(document.getElementById("root")!);
let serial = 0;
Object.assign(window, {
  overviewFamilies,
  showOverview(mode: string, nodes: CanvasNode[], edges: CanvasEdge[]) {
    const canvas = { id: "overview-" + ++serial, title: "设计与学习", version: 1, canvas_type: "knowledge_discovery" };
    const scenes = mode === "preview" ? <div style={{ width: "min(640px,100%)" }}>
      <CanvasProjectPreview canvas={{ ...canvas, node_count: nodes.length, preview_nodes: nodes, preview_edges: edges } as any}/>
    </div> : mode === "map" ? <div style={{ display: "flex", height: "100vh" }}>
      <CanvasReadingMap nodes={nodes} edges={edges} selected="" disabled={false} onSelect={() => {}}/>
    </div> : <section className="knowledge-canvas-wrap" style={{ height: "100vh" }}>
      <KnowledgeCanvas initialOverview detail={{ canvas, nodes, edges } as any} onSave={async () => { throw Error("Unexpected save"); }}/>
    </section>;
    root.render(<div key={serial}>{scenes}</div>);
  }
});
