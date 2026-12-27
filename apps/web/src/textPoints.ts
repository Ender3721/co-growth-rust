import type { CanvasDraft, CanvasNode } from "./types";
import { layoutCardSequence } from "./canvasCardSequence";

export type TextPointMode = "auto" | "lines" | "paragraphs" | "markdown";
export const TEXT_POINT_INPUT_LIMIT = 200_000;
export const TEXT_POINT_COUNT_LIMIT = 1_000;
export const TEXT_POINT_CONTENT_LIMIT = 100_000;

// A decimal/date is not a list marker. Dot-numbered outlines require a final
// dot ("1.2. Title"); bare "3.14" stays intact even when followed by whitespace.
const marker = /^(?:[（(](?:[0-9０-９]{1,4}|[一二三四五六七八九十百零〇两]+)[)）][、.．]?|[0-9０-９]{1,4}(?:[.．][0-9０-９]{1,3})*(?:[、)）:：]|[.．](?![0-9０-９]))|[一二三四五六七八九十百零〇两]+[、)）]|[①-⑳㉑-㉟㊱-㊿]|[-*+][ \t]+|[•●○▪▫◦‣·][ \t]*)[ \t]*/u;

function inlineItems(line: string): string[] {
  // Only split an inline Arabic list when it starts with a marker and all
  // following markers form a consecutive sequence with the same punctuation.
  const first = /^(\d{1,3})([、)）]|[.．](?!\d))[ \t]*/u.exec(line);
  if (!first) return [line];
  const matches = [...line.matchAll(/(?:^|[ \t]+)(\d{1,3})([、)）]|[.．](?!\d))[ \t]*/gu)];
  if (matches.length < 2 || matches.some((match, index) => Number(match[1]) !== Number(first[1]) + index || match[2] !== first[2])) return [line];
  return matches.map((match, index) => line.slice(match.index, matches[index + 1]?.index).trim());
}

/** Local, deterministic splitting. Fenced code stays together in every mode. */
export function splitTextPoints(input: string, mode: TextPointMode = "auto"): string[] {
  const lines = input.replace(/\r\n?|\u2028|\u2029/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const units: Array<{ text: string; marked: boolean }> = [];
  let fence = "", fenced: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (fence) {
      fenced.push(raw);
      if (line.startsWith(fence) && new RegExp(`^${fence[0]}{${fence.length},}\\s*$`).test(line)) {
        units.push({ text: fenced.join("\n"), marked: false }); fence = ""; fenced = [];
      }
      continue;
    }
    const opening = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
    if (opening) { fence = opening; fenced = [raw]; continue; }
    if (mode === "markdown") {
      units.push({text:raw, marked:/^ {0,3}#{1,6}(?:[ \t]+|$)/.test(raw)});
      continue;
    }
    for (const item of mode === "auto" ? inlineItems(line) : [line]) {
      const prefix = marker.exec(item)?.[0];
      units.push({ text: mode === "paragraphs" ? item : prefix ? item.slice(prefix.length) : item, marked: !!prefix });
    }
  }
  if (fenced.length) units.push({ text: fenced.join("\n"), marked: false });
  if (mode === "lines" || (mode === "auto" && !units.some(unit => unit.marked))) return units.map(unit => unit.text.trim()).filter(Boolean);

  const points: string[] = [];
  let current: string[] = [];
  const flush = () => { const text = current.join("\n").trim(); if (text) points.push(text); current = []; };
  for (const unit of units) {
    if (mode === "paragraphs" ? !unit.text : unit.marked) flush();
    current.push(unit.text);
  }
  flush();
  return points;
}

export function textPointTitle(content: string): string {
  return Array.from(content.split("\n").find(line => line.trim())?.trim().replace(/^#{1,6}\s+/, "") || "").slice(0, 80).join("");
}

export function buildTextPointCanvas(title: string, points: string[], idFactory = () => crypto.randomUUID(), mode: TextPointMode = "auto"): CanvasDraft {
  if (!points.length || points.length > TEXT_POINT_COUNT_LIMIT || points.some(point => !point.trim() || point.length > TEXT_POINT_CONTENT_LIMIT)) throw new Error("invalid_text_points");
  const timestamp = new Date().toISOString();
  const nodes: CanvasNode[] = points.map((content, index) => ({
    id: idFactory(), type: "note", title: textPointTitle(content), content,
    x: 80, y: 80,
    width: 360, height: 300, locked: true, media: [],
    createdAt: new Date(Date.parse(timestamp) + index).toISOString(), updatedAt: timestamp
  }));
  const canvasTitle = title.trim().slice(0, 255);
  if (mode === "markdown") {
    const edges: CanvasDraft["edges"] = [];
    const ancestors: {level: number; id: string}[] = [];
    nodes.forEach((node, index) => {
      const heading = /^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(node.content.split("\n", 1)[0]);
      const level = heading?.[1].length ?? 0;
      while (ancestors.length && ancestors[ancestors.length-1].level >= level) ancestors.pop();
      const parent = ancestors[ancestors.length-1];
      if (parent) {
        node.parentNodeId = parent.id;
        edges.push({id:idFactory(), source:parent.id, target:node.id, label:""});
      }
      node.x = 80 + ancestors.length * 420;
      node.y = 80 + index * 380;
      if (level) ancestors.push({level, id:node.id});
    });
    return { title: canvasTitle, nodes, edges };
  }
  return { title: canvasTitle, ...layoutCardSequence(nodes, [], idFactory) };
}
