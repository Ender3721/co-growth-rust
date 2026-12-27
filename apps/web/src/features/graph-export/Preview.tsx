import { memo, useId } from "react";
import { t } from "../../i18n";
import { tableRows, type Format, type Table } from "./formats";
import { center, connectors, drawioLayout, topology, type Box, type ExchangeGraph } from "./model";

function boundary(box: Box, point: { x: number; y: number }) {
  const c = center(box), dx = point.x - c.x, dy = point.y - c.y;
  const k = Math.max(1, 2 * Math.abs(dx) / box.width, 2 * Math.abs(dy) / box.height);
  return { x: c.x + dx / k, y: c.y + dy / k };
}

function excerpt(text: string, max: number) {
  const chars = Array.from(text.slice(0, 2 * max + 1));
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : chars.join("");
}

/** Keep bilingual titles legible without letting text spill across neighboring nodes. */
function titleLines(title: string, width: number, lines: number) {
  const chars = Array.from(title.slice(0, 256).replace(/\s+/g, " "));
  const pair = chars.join("").split(" · ");
  if (lines === 2 && pair.length === 2 && pair.every(part => Array.from(part)
    .reduce((size, char) => size + (/[a-z0-9 .,:]/i.test(char) ? .61 : 1), 0) <= width)) return pair;
  const rows: string[] = [];
  let line = "", used = 0;
  for (const char of chars) {
    const amount = /[a-z0-9 .,:·]/i.test(char) ? .61 : 1;
    if (line && used + amount > width) {
      if (rows.length === lines - 1) return [...rows, Array.from(line).slice(0,-1).join("").trimEnd() + "…"];
      rows.push(line.trim());
      line = ""; used = 0;
    }
    line += char; used += amount;
  }
  return [...rows, line.trim()];
}

function TablePreview({graph, table}: {graph: ExchangeGraph; table: Table}) {
  const rows = [];
  for (const row of tableRows(graph, table)) {
    rows.push(row);
    if (rows.length >= 7) break;
  }
  return <div className="cge-scroll" tabIndex={0}>
    <table>
      <thead><tr>{rows[0].map(value => <th key={String(value)}>{value}</th>)}</tr></thead>
      <tbody>{rows.slice(1).map((row, i) => <tr key={i}>
        {row.map((value, j) => <td key={j}>{excerpt(String(value), 38)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

// This is a map of the exported structure. Only the preview is sampled.
// A diagram editor or Graphviz can lay the same graph out differently.
function MapPreview({graph, flat}: {graph: ExchangeGraph; flat: boolean}) {
  const arrow = useId().replace(/:/g, "") + "-arrow";
  const visible = (flat ? topology(graph) : graph.nodes).slice(0, 100);
  const frames = flat ? [] : graph.frames.slice(0, 20);
  const boxes = [...visible, ...frames], ids = new Set(boxes.map(v => v.id));
  if (!boxes.length) return <p className="cge-empty">{t("当前范围没有可导出的节点。")}</p>;
  const edges = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)).slice(0, 180);
  const links = connectors({ ...graph, nodes: visible, frames, edges });
  const bends = links.flatMap(c => c.points);
  const x = Math.min(...boxes.map(v => v.x), ...bends.map(p => p.x));
  const y = Math.min(...boxes.map(v => v.y), ...bends.map(p => p.y));
  const w = Math.max(...boxes.map(v => v.x + v.width), ...bends.map(p => p.x)) - x;
  const h = Math.max(...boxes.map(v => v.y + v.height), ...bends.map(p => p.y)) - y;
  const unit = Math.max(w / 470, h / 176);
  const sampled = edges.length < graph.edges.length || visible.length < (flat ? topology(graph) : graph.nodes).length || frames.length < (!flat ? graph.frames.length : 0);
  return <>
    <svg className="cge-map" viewBox={[x - 14 * unit, y - 14 * unit, w + 28 * unit, h + 28 * unit].join(" ")}
      role="img" aria-label={t("导出结构预览")}>
      <defs><marker id={arrow} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
        <path fill="var(--teal)" d="M0 0L6 3L0 6Z"/>
      </marker></defs>
      {frames.map(f => <rect key={f.id} x={f.x} y={f.y} width={f.width} height={f.height} rx={5 * unit}
        fill="var(--teal-soft)" fillOpacity=".43" stroke="var(--teal)" strokeWidth={unit} strokeDasharray={4 * unit}/>)}
      {links.map(({edge, from, to, points}) => {
        const path = [boundary(from, points[0] ?? center(to)), ...points, boundary(to, points[points.length - 1] ?? center(from))];
        return <polyline key={edge.id} points={path.map(p => p.x + "," + p.y).join(" ")}
          markerEnd={edge.directed ? "url(#" + arrow + ")" : undefined} strokeWidth={1.6 * unit}
          stroke="var(--teal)" fill="none" strokeLinejoin="round"><title>{edge.label}</title></polyline>;
      })}
      {visible.map(n => {
        const font = Math.min(12.5 * unit, n.height * .46);
        const width = (n.width - 10 * unit) / font;
        const lines = font >= 7 * unit && width >= 2
          ? titleLines(n.title || n.id, width, n.height > 3.1 * font ? 2 : 1) : [];
        return <g key={n.id}>
          <title>{n.title}</title>
          <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={Math.min(5 * unit, n.height / 4)}
            fill="var(--paper)" stroke="var(--teal)" strokeWidth={1.25 * unit}/>
          {lines.map((line, index) => <text key={index} x={center(n).x}
            y={center(n).y + (index - (lines.length - 1) / 2) * font * 1.4} dominantBaseline="central"
            textAnchor="middle" fontSize={font} fill="var(--ink)">{line}</text>)}
        </g>;
      })}
    </svg>
    {sampled && <small className="cge-sampled">{t("预览只展示部分节点和连线，文件包含整个所选范围。")}</small>}
  </>;
}

export const Preview = memo(function Preview({ graph, format, table, source, code }: {
  graph: ExchangeGraph; format: Format; table: Table; source: string; code: boolean;
}) {
  if (code) return <pre className="cge-scroll" tabIndex={0}>{source.slice(0, 4000)}{source.length > 4000 && "\n… " + t("仅预览前 4,000 个字符")}</pre>;
  if (format === "csv") return <TablePreview graph={graph} table={table}/>;
  return <MapPreview graph={format === "drawio" ? drawioLayout(graph) : graph} flat={format === "graphml" || format === "dot"}/>;
});
