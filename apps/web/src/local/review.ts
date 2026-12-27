import type { Piece, Proposal, Relation } from "./draft";

export type Row = Piece & { included: boolean; parent?: number };

// Source numbers remain stable in the review while the saved nodes are
// compacted. Never copy a source index to a saved edge without remapping it.
export function review(rows: Row[], organize: (items: Piece[]) => Relation[]) {
  const index = new Map<number, number>();
  const sources: number[] = [];
  const items: Piece[] = [];
  const incoming: number[][] = rows.map(() => []);
  const detached = new Set<number>();
  const blank = new Set<number>();
  rows.forEach(({ included, title, content }, source) => {
    if (!included) return;
    index.set(source, items.length);
    sources.push(source);
    if (!content.trim()) blank.add(source);
    items.push({ title, content });
  });
  const inherited = items.length ? organize(items) : [];
  const chosen = new Map<number, number>();
  for (const source of sources) {
    const parent = rows[source].parent;
    if (parent === undefined) continue;
    const from = index.get(parent);
    if (from === undefined || parent >= source) {
      detached.add(source);
      continue;
    }
    chosen.set(index.get(source)!, from);
  }
  const links = inherited.filter(edge => !chosen.has(edge.to));
  for (const [to, from] of chosen) links.push({ from, to });
  for (const { from, to } of links) incoming[sources[to]].push(sources[from] + 1);
  const proposal: Proposal = { items, links };
  return { proposal, incoming, detached, sources, blank, ready: !!items.length && !blank.size };
}

// A tree has exactly one earlier parent for every card except the root.
// Position each parent at its children's midpoint and give sibling subtrees
// disjoint rows. Chains and stars keep their existing compact canvas layout.
export function branchPositions(count: number, links: Relation[]) {
  if (count < 4 || count > 200 || links.length !== count - 1) return;
  const children: number[][] = Array.from({ length: count }, () => []);
  const assigned = new Set<number>();
  for (const { from, to } of links) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to ||
        to >= count || assigned.has(to)) return;
    assigned.add(to);
    children[from].push(to);
  }
  if (children[0].length === count - 1 || children.every(list => list.length <= 1)) return;
  const points: { col: number; row: number }[] = [];
  let next = 0;
  function visit(source: number, col: number): number {
    const rows = children[source].sort((a,b)=>a-b).map(child => visit(child, col + 1));
    const row = rows.length ? (rows[0] + rows[rows.length - 1]) / 2 : next++;
    points[source] = { col, row };
    return row;
  }
  visit(0, 0);
  return points;
}
