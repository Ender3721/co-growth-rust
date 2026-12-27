import { canvasGraphJson, GRAPH_FILE_MAX_BYTES } from "../../canvasGraphFormat";
import { t } from "../../i18n";
import type { CanvasDetail } from "../../types";
import { projectGraph, topology, type ExchangeGraph, type Projection } from "./model";
import { serializeGraph, targets, type Format, type Options } from "./formats";

export { fileStem, serializeGraph, targets, type ExternalFormat, type Format, type Options, type Table } from "./formats";
export { projectGraph, type ExchangeGraph, type Projection } from "./model";

function counts(graph: ExchangeGraph, format: Format, options: Options) {
  if (format === "csv" && options.table === "edges") return { nodes: 0, groups: 0, edges: graph.edges.length };
  const flat = format === "graphml" || format === "dot" || (format === "csv" && options.table === "nodes");
  return {
    nodes: flat ? topology(graph).length : graph.nodes.length,
    groups: flat ? 0 : graph.frames.length,
    edges: format === "csv" && options.table === "nodes" ? 0 : graph.edges.length
  };
}

/** Build a download once. File preview and download always use the very same bytes. */
export function prepareExport(detail: CanvasDetail, format: Format, options: Projection & Options = {}) {
  if (format === "json" && (options.selected || options.includeContent === false))
    throw Error(t("Co-Growth JSON 需要导出整张画布及正文。"));
  const graph = projectGraph({ title: detail.canvas.title, nodes: detail.nodes, edges: detail.edges }, options);
  const totals = counts(graph, format, options);
  const source = format === "json" ? canvasGraphJson(detail) : serializeGraph(graph, format, options);
  const blob = new Blob([source], { type: targets[format].mime + ";charset=utf-8" });
  const exceedsImportLimit = (format === "json" || format === "graphml") && blob.size > GRAPH_FILE_MAX_BYTES;
  return { graph, totals, source, blob, exceedsImportLimit };
}
