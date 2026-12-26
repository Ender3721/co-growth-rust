import type { CanvasEdge, CanvasNode } from './types';

export type CanvasGrowthTimeline = {
  start: number;
  steps: number[];
  nodes: ReadonlyMap<string, number>;
  edges: ReadonlyMap<string, number>;
  undated: number;
};

const timestamp = (value?: string) => {
  if (!value) return undefined;
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : undefined;
};

/** Pure, deterministic frame source for playback and future animation export.
 * Times describe entry into this canvas, never the age of a collected card.
 * Existing content/positions are used; this is not a revision-history replay.
 */
export function canvasGrowthTimeline(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], createdAt?: string,
  pending: ReadonlyMap<string, number> = new Map()): CanvasGrowthTimeline {
  const dated = nodes.flatMap(node => timestamp(node.createdAt) ?? pending.get(`node:${node.id}`) ?? []);
  const start = timestamp(createdAt) ?? (dated.length ? Math.min(...dated) : 0);
  let undated = 0;
  const nodeTimes = new Map(nodes.map(node => {
    const at = timestamp(node.createdAt) ?? pending.get(`node:${node.id}`);
    if (at === undefined) undated++;
    return [node.id, Math.max(0, (at ?? start) - start)] as const;
  }));
  const edgeTimes = new Map<string, number>();
  for (const edge of edges) {
    if (!nodeTimes.has(edge.source) || !nodeTimes.has(edge.target)) continue;
    const at = timestamp(edge.created_at) ?? pending.get(`edge:${edge.id}`);
    edgeTimes.set(edge.id, Math.max(0, (at ?? start) - start, nodeTimes.get(edge.source)!, nodeTimes.get(edge.target)!));
  }
  return { start, nodes: nodeTimes, edges: edgeTimes, steps: [...new Set([...nodeTimes.values(), ...edgeTimes.values()])].sort((a, b) => a - b), undated };
}

/** Step zero is an empty canvas; simultaneous additions appear together. */
export function canvasGrowthFrame(timeline: CanvasGrowthTimeline, step: number) {
  const index = Math.max(0, Math.min(timeline.steps.length, Math.floor(Number.isFinite(step) ? step : 0)));
  const elapsed = index ? timeline.steps[index - 1] : -1;
  return {
    index, elapsed: Math.max(0, elapsed),
    nodes: new Set([...timeline.nodes].filter(([, time]) => time <= elapsed).map(([id]) => id)),
    edges: new Set([...timeline.edges].filter(([, time]) => time <= elapsed).map(([id]) => id))
  };
}

export function canvasGrowthElapsed(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000), days = Math.floor(seconds / 86400);
  return `${days ? `${days}d ` : ''}${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
