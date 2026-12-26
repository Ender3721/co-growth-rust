export function fixture(shape, count) {
  let seed = 3721;
  const random = n => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  const nodes = [], edges = [];
  for (let i = 0; i < count; i++) {
    const id = 'n' + i;
    const node = { id, type: 'source', title: id, content: 'sample', locked: false,
      x: random(900), y: random(700), width: 300 + random(60), height: 180 + random(80) };
    if (shape === 'chain' && i) node.parentNodeId = 'n' + (i - 1);
    if (shape === 'wide' && i) node.parentNodeId = 'n0';
    if (shape === 'missing' && i) node.parentNodeId = 'absent';
    if (shape === 'cycle' || (shape === 'missing' && i % 2))
      edges.push({ id: 'e' + i, source: shape === 'cycle' ? 'n' + ((i + count - 1) % count) : 'n0', target: id });
    nodes.push(node);
  }
  return { nodes, edges };
}
