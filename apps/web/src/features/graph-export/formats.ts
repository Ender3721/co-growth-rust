import { t } from "../../i18n";
import { center, connectors, drawioLayout, textOf, topology, type ExchangeGraph, type Vertex } from "./model";

export const targets = {
  canvas: { name: "JSON Canvas", extension: "canvas", mime: "application/json" },
  graphml: { name: "GraphML", extension: "graphml", mime: "application/graphml+xml" },
  dot: { name: "DOT", extension: "dot", mime: "text/vnd.graphviz" },
  drawio: { name: "Draw.io", extension: "drawio", mime: "application/xml" },
  csv: { name: "CSV", extension: "csv", mime: "text/csv" },
  json: { name: "Co-Growth JSON", extension: "cggraph.json", mime: "application/json" }
} as const;
export type Format = keyof typeof targets;
export type ExternalFormat = Exclude<Format, "json">;
export type Table = "all" | "nodes" | "edges";
export type Options = { table?: Table; uniformDirection?: boolean };

export function fileStem(title: string) {
  let stem = Array.from(title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_").trim())
    .slice(0, 80).join("").replace(/[. ]+$/, "");
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = "_" + stem;
  return stem || "canvas";
}

function jsonCanvas(graph: ExchangeGraph) {
  const box = (v: Vertex) => ({
    id: v.id, x: Math.round(v.x), y: Math.round(v.y),
    width: Math.max(1, Math.round(v.width)), height: Math.max(1, Math.round(v.height))
  });
  const nodes = [
    ...graph.frames.map(v => ({ ...box(v), type: "group", label: v.title, color: "#48877C" })),
    ...graph.nodes.map(v => ({ ...box(v), type: "text", text: textOf(v) }))
  ];
  const positions = new Map(nodes.map(v => [v.id, center(v)]));
  const edges = graph.edges.map(e => {
    const a = positions.get(e.source)!, b = positions.get(e.target)!;
    const horizontal = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y);
    const [fromSide, toSide] = e.source === e.target ? ["right", "top"] : horizontal ?
      (b.x >= a.x ? ["right", "left"] : ["left", "right"]) :
      (b.y >= a.y ? ["bottom", "top"] : ["top", "bottom"]);
    return {
      id: e.id, fromNode: e.source, fromEnd: "none", fromSide,
      toNode: e.target, toEnd: e.directed ? "arrow" : "none", toSide, label: e.label
    };
  });
  return JSON.stringify({ nodes, edges }, null, 2) + "\n";
}

// XML 1.0: preserve attribute whitespace, including line breaks, via references.
// The Unicode flag keeps valid UTF-16 pairs (e.g. emoji) together.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "\ufffd")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
  .replace(/\r/g, "&#13;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");
const prolog = '<?xml version="1.0" encoding="UTF-8"?>';

function graphML(graph: ExchangeGraph, uniform: boolean) {
  const directed = uniform || !graph.edges.length || graph.edges.some(e => e.directed);
  const keys = [
    ["title","graph","title"], ["name","node","label"], ["type","node","kind"],
    ...(graph.includeContent ? [["body","node","content"]] : []),
    ...["x","y","width","height"].map(k => [k,"node",k,"double"]),
    ["relation","edge","label"], ["kind","edge","kind"],
    ...(uniform ? [["direction","edge","originalDirected","boolean"]] : [])
  ];
  const data = (key: string, value: string | number | boolean) =>
    '<data key="' + key + '">' + xml(String(value)) + '</data>';
  const lines = [prolog, '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    ...keys.map(([id, scope, name, type]) =>
      '  <key id="' + id + '" for="' + scope + '" attr.name="' + name + '" attr.type="' + (type || "string") + '"/>'),
    '  <graph id="G" edgedefault="' + (directed ? "directed" : "undirected") + '">',
    '    ' + data("title", graph.title)];
  for (const n of topology(graph)) {
    lines.push('    <node id="' + n.id + '">',
      '      ' + data("name", n.title) + data("type", n.kind) + (graph.includeContent ? data("body", n.content) : ""),
      '      ' + data("x", n.x) + data("y", n.y) + data("width", n.width) + data("height", n.height),
      '    </node>');
  }
  for (const e of graph.edges) {
    const override = !uniform && directed !== e.directed ? ' directed="' + e.directed + '"' : "";
    lines.push('    <edge id="' + e.id + '" source="' + e.source + '" target="' + e.target + '"' + override + '>',
      '      ' + data("relation", e.label) + data("kind", e.kind) + (uniform ? data("direction", e.directed) : ""),
      '    </edge>');
  }
  return lines.concat("  </graph>", "</graphml>", "").join("\n");
}

// All DOT identifiers are generated locally. Quote labels as strings, never HTML.
// Escape backslashes first so, for example, a title containing \N stays literal.
const dotString = (s: string) => '"' + s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "\ufffd")
  .replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r\n?|\n/g, "\\n") + '"';
function dot(graph: ExchangeGraph) {
  const directed = !graph.edges.length || graph.edges.some(e => e.directed);
  const lines = [(directed ? "digraph" : "graph") + " G {",
    '  graph [charset="UTF-8", rankdir=LR, labelloc=t, label=' + dotString(graph.title) + '];',
    '  node [shape=box, style="rounded,filled", color="#6b958b", fillcolor="#f2f8f6"];',
    '  edge [color="#57726d", fontcolor="#304b46"];'];
  for (const n of topology(graph)) {
    const attributes = ["label=" + dotString(n.title || n.id), "kind=" + dotString(n.kind)];
    if (graph.includeContent && n.content) attributes.push("tooltip=" + dotString(n.content));
    lines.push("  " + n.id + " [" + attributes.join(", ") + "];");
  }
  for (const e of graph.edges) {
    const attributes = ['id="' + e.id + '"', "label=" + dotString(e.label)];
    if (e.kind) attributes.push("kind=" + dotString(e.kind));
    if (directed && !e.directed) attributes.push("dir=none");
    lines.push("  " + e.source + (directed ? " -> " : " -- ") + e.target + " [" + attributes.join(", ") + "];");
  }
  return lines.concat("}", "").join("\n");
}

function drawio(graph: ExchangeGraph) {
  const lines = [prolog, '<mxfile host="app.diagrams.net" compressed="false">',
    '  <diagram id="page1" name="' + xml(graph.title || "1") + '">',
    '    <mxGraphModel grid="1" gridSize="10" page="0" arrows="1" connect="1">',
    '      <root>', '        <mxCell id="0"/>', '        <mxCell id="1" parent="0"/>'];
  function vertex(n: Vertex, frame: boolean) {
    const shape = n.kind === "ellipse" ? "ellipse;" : n.kind === "diamond" ? "rhombus;" : "rounded=1;";
    const compact = n.height < 115;
    const style = frame
      ? "rounded=1;arcSize=5;dashed=1;fillColor=none;strokeColor=#47837C;verticalLabelPosition=top;verticalAlign=bottom;align=center;fontStyle=1;labelBackgroundColor=#FFFFFF;spacing=5;fontSize=13;"
      : shape + "fillColor=#F7FBFA;strokeColor=#7CA89E;align=left;verticalAlign=top;overflow=hidden;" +
        (compact ? "spacing=6;fontSize=13;" : "spacing=9;fontSize=14;");
    // Plain text labels are editable and cannot turn card HTML into active markup.
    const label = compact && n.title && n.content ? n.title + "\n" + n.content : textOf(n);
    lines.push('        <mxCell id="' + n.id + '" value="' + xml(label) + '" vertex="1" parent="1" style="' +
      style + 'html=0;whiteSpace=wrap;fontColor=#243F3A;">',
      '          <mxGeometry x="' + n.x + '" y="' + n.y + '" width="' + n.width + '" height="' + n.height + '" as="geometry"/>',
      '        </mxCell>');
  }
  for (const frame of graph.frames) vertex(frame, true);
  for (const n of graph.nodes) vertex(n, false);
  for (const { edge: e, points } of connectors(graph)) {
    const style = "html=0;rounded=1;labelBackgroundColor=#FFFFFF;fontSize=13;strokeColor=#597973;fontColor=#334B47;startArrow=none;endArrow=" +
      (e.directed ? "classic;" : "none;") + (e.source === e.target ? "exitX=1;exitY=0.5;entryX=0.5;entryY=0;" : "");
    lines.push('        <mxCell id="' + e.id + '" value="' + xml(e.label) + '" edge="1" parent="1" source="' +
      e.source + '" target="' + e.target + '" style="' + style + '">',
      '          <mxGeometry relative="1" as="geometry">');
    if (points.length) lines.push('            <Array as="points">',
      ...points.map(p => '              <mxPoint x="' + p.x + '" y="' + p.y + '"/>'), '            </Array>');
    lines.push('          </mxGeometry>', '        </mxCell>');
  }
  return lines.concat("      </root>", "    </mxGraphModel>", "  </diagram>", "</mxfile>", "").join("\n");
}

type Value = string | number | boolean;
export function* tableRows(graph: ExchangeGraph, table: Table): Generator<Value[]> {
  const body = graph.includeContent;
  const nodeColumns = ["title", ...(body ? ["content"] : []), "x", "y", "width", "height"];
  const edgeColumns = ["source", "target", "label", "directed"];
  if (table === "all") yield ["record", "id", "kind", ...nodeColumns, ...edgeColumns, "members"];
  else if (table === "nodes") yield ["id", "kind", ...nodeColumns];
  else yield ["id", "kind", ...edgeColumns];
  if (table !== "edges") {
    for (const n of table === "nodes" ? topology(graph) : [...graph.nodes, ...graph.frames]) {
      const values = [n.id, n.kind, n.title, ...(body ? [n.content] : []), n.x, n.y, n.width, n.height];
      const members = "members" in n && Array.isArray(n.members) ? n.members : undefined;
      yield table === "nodes" ? values : [members ? "group" : "node", ...values, "", "", "", "", members?.join(" ") ?? ""];
    }
  }
  if (table !== "nodes") {
    for (const e of graph.edges) {
      const values = [e.source, e.target, e.label, e.directed];
      yield table === "edges" ? [e.id, e.kind, ...values]
        : ["edge", e.id, e.kind, ...nodeColumns.map(() => ""), ...values, ""];
    }
  }
}
function csvCell(value: Value) {
  if (typeof value !== "string") return String(value);
  // Formula-like text stays text when opened in a spreadsheet. Numeric coordinates stay numeric.
  const prefix = /^[\s\u0000-\u001f\ufeff]*[=+\-@＝＋－＠]/u.test(value) ? "\t" : "";
  return '"' + prefix + value.replace(/"/g, '""') + '"';
}
function csv(graph: ExchangeGraph, table: Table) {
  const lines = [];
  for (const row of tableRows(graph, table)) lines.push(row.map(csvCell).join(","));
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

export function serializeGraph(graph: ExchangeGraph, format: ExternalFormat, options: Options = {}): string {
  switch (format) {
    case "canvas": return jsonCanvas(graph);
    case "graphml": return graphML(graph, !!options.uniformDirection);
    case "dot": return dot(graph);
    case "drawio": return drawio(drawioLayout(graph));
    case "csv": return csv(graph, options.table ?? "all");
    default: throw Error(t("不支持这种导出格式。"));
  }
}
