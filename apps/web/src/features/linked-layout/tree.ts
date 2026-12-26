export type LinkedGraphTreeNode = { id: string; x: number; y: number; width?: number; height?: number };
export type LinkedGraphTreeLayoutOptions = { horizontalGap?: number; verticalGap?: number; componentGap?: number; paddingX?: number; paddingY?: number; gridSize?: number };
type Unit = { id: number; members: number[]; order: number; xOrder: number; width: number; height: number; level: number; children: number[]; span: number };
const positive = (value: number | undefined, fallback: number) => value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
const nonnegative = (value: number | undefined, fallback: number) => value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
const finite = (value: number | undefined, fallback: number) => value !== undefined && Number.isFinite(value) ? value : fallback;

/**
 * Arrange an inverted tree/forest without changing relations or node metadata.
 * Shared children use a stable deepest primary parent for spacing. Cyclic components
 * stay visible as a horizontal block because no ordering can point every cycle edge downward.
 */
export function layoutLinkedGraphTree<T extends LinkedGraphTreeNode>(nodes: T[], edges: Array<{ source: string; target: string }>, options: LinkedGraphTreeLayoutOptions = {}): T[] {
  if (!nodes.length) return nodes;
  const indexes = new Map(nodes.map((node, index) => [node.id, index]));
  if (indexes.size !== nodes.length) return nodes;
  const grid = nonnegative(options.gridSize, 24);
  const slot = (size: number) => grid ? Math.ceil(size / grid) * grid : size;
  const snap = (value: number) => grid ? Math.round(value / grid) * grid : value;
  const horizontalGap = slot(nonnegative(options.horizontalGap, 48)), verticalGap = slot(nonnegative(options.verticalGap, 72)), componentGap = slot(nonnegative(options.componentGap, 144));
  const widths = nodes.map(node => slot(positive(node.width, 225))), heights = nodes.map(node => slot(positive(node.height, 160)));
  const ordered = (a: number, b: number) => finite(nodes[a].x, a) - finite(nodes[b].x, b) || a - b;
  const outgoing = nodes.map(() => new Set<number>());
  for (const edge of edges) {
    const source = indexes.get(edge.source), target = indexes.get(edge.target);
    if (source !== undefined && target !== undefined) outgoing[source].add(target);
  }
  // Tarjan collapses cycles before assigning depth, including graphs that are not trees.
  const discovery = nodes.map(() => -1), low = nodes.map(() => -1), onStack = new Set<number>(), stack: number[] = [], components: number[][] = [];
  let nextDiscovery = 0;
  function visit(index: number) {
    discovery[index] = low[index] = nextDiscovery++; stack.push(index); onStack.add(index);
    for (const target of [...outgoing[index]].sort(ordered)) {
      if (discovery[target] === -1) { visit(target); low[index] = Math.min(low[index], low[target]); }
      else if (onStack.has(target)) low[index] = Math.min(low[index], discovery[target]);
    }
    if (low[index] === discovery[index]) {
      const members: number[] = [];
      let member: number;
      do { member = stack.pop()!; onStack.delete(member); members.push(member); } while (member !== index);
      components.push(members.sort(ordered));
    }
  }
  for (const index of nodes.map((_, index) => index).sort(ordered)) if (discovery[index] === -1) visit(index);
  const unitOf = nodes.map(() => -1);
  const units: Unit[] = components.map((members, id) => {
    members.forEach(member => { unitOf[member] = id; });
    return { id, members, order: Math.min(...members), xOrder: finite(nodes[members[0]].x, members[0]), width: members.reduce((sum, member) => sum + widths[member], 0) + horizontalGap * (members.length - 1), height: Math.max(...members.map(member => heights[member])), level: 0, children: [], span: 0 };
  });
  const unitOrder = (a: number, b: number) => units[a].xOrder - units[b].xOrder || units[a].order - units[b].order;
  const nextUnits = units.map(() => new Set<number>()), previousUnits = units.map(() => new Set<number>()), neighbors = units.map(() => new Set<number>());
  for (let source = 0; source < outgoing.length; source++) for (const target of outgoing[source]) {
    const from = unitOf[source], to = unitOf[target];
    if (from === to) continue;
    nextUnits[from].add(to); previousUnits[to].add(from); neighbors[from].add(to); neighbors[to].add(from);
  }
  const indegree = previousUnits.map(previous => previous.size), queue = units.filter(unit => !indegree[unit.id]).map(unit => unit.id).sort(unitOrder);
  while (queue.length) {
    const id = queue.shift()!;
    for (const child of [...nextUnits[id]].sort(unitOrder)) {
      units[child].level = Math.max(units[child].level, units[id].level + 1);
      if (--indegree[child] === 0) { queue.push(child); queue.sort(unitOrder); }
    }
  }
  for (const unit of units) {
    const parents = [...previousUnits[unit.id]].sort((a, b) => units[b].level - units[a].level || unitOrder(a, b));
    if (parents.length) units[parents[0]].children.push(unit.id);
  }
  units.forEach(unit => unit.children.sort(unitOrder));
  function span(id: number): number {
    const unit = units[id];
    if (unit.span) return unit.span;
    const childrenWidth = unit.children.reduce((sum, child) => sum + span(child), 0) + horizontalGap * Math.max(0, unit.children.length - 1);
    return unit.span = Math.max(unit.width, childrenWidth);
  }
  units.forEach(unit => { span(unit.id); });
  const levelHeights: number[] = [];
  units.forEach(unit => { levelHeights[unit.level] = Math.max(levelHeights[unit.level] || 0, unit.height); });
  const levelY = [snap(finite(options.paddingY, 0))];
  for (let level = 1; level < levelHeights.length; level++) levelY[level] = levelY[level - 1] + levelHeights[level - 1] + verticalGap;
  const weakComponents: number[][] = [], reached = new Set<number>();
  for (const unit of [...units].sort((a, b) => unitOrder(a.id, b.id))) {
    if (reached.has(unit.id)) continue;
    const group = [unit.id]; reached.add(unit.id);
    for (let index = 0; index < group.length; index++) for (const neighbor of neighbors[group[index]]) if (!reached.has(neighbor)) { reached.add(neighbor); group.push(neighbor); }
    weakComponents.push(group);
  }
  const positions = new Map<number, { x: number; y: number }>();
  function place(id: number, left: number) {
    const unit = units[id];
    let memberLeft = left + (unit.span - unit.width) / 2;
    for (const member of unit.members) { positions.set(member, { x: snap(memberLeft), y: levelY[unit.level] }); memberLeft += widths[member] + horizontalGap; }
    const childrenWidth = unit.children.reduce((sum, child) => sum + units[child].span, 0) + horizontalGap * Math.max(0, unit.children.length - 1);
    let childLeft = left + (unit.span - childrenWidth) / 2;
    for (const child of unit.children) { place(child, childLeft); childLeft += units[child].span + horizontalGap; }
  }
  let componentLeft = snap(finite(options.paddingX, 0));
  for (const group of weakComponents) {
    const roots = group.filter(id => !previousUnits[id].size).sort(unitOrder);
    let rootLeft = componentLeft;
    for (const root of roots) { place(root, rootLeft); rootLeft += units[root].span + horizontalGap; }
    componentLeft = rootLeft - horizontalGap + componentGap;
  }
  return nodes.map((node, index) => ({ ...node, ...positions.get(index)! }));
}
