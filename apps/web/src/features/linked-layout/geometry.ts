export const linkedNodeDiameter = 136;
export const linkedReaderWidth = 272;
export const linkedColumnGap = 48;
export const linkedRowGap = 44;

type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type LinkedNodeBox = Point & Size & { round: boolean };

/** Remove oversized empty strips in old layouts, keeping each row, column and branch in order. */
export function compactLinkedGraphGaps<T extends Point>(nodes: T[]): T[] {
  function compactAxis(axis: keyof Point, gap: number) {
    const values = [...new Set(nodes.map(node => node[axis]))].sort((a, b) => a - b);
    if (!values.some((value, index) => index > 0 && value - values[index - 1] > 3 * linkedNodeDiameter)) return;
    const compact = new Map<number, number>();
    let position = values[0];
    values.forEach((value, index) => {
      if (index) position += Math.min(value - values[index - 1], linkedNodeDiameter + gap);
      compact.set(value, position);
    });
    return compact;
  }
  const columns = compactAxis("x", linkedColumnGap), rows = compactAxis("y", linkedRowGap);
  return columns || rows ? nodes.map(node => ({ ...node, x: columns?.get(node.x) ?? node.x, y: rows?.get(node.y) ?? node.y })) : nodes;
}

export function linkedNodeBox(position: Point, reader?: Size): LinkedNodeBox {
  return { x: position.x, y: position.y, width: reader?.width ?? linkedNodeDiameter,
    height: reader?.height ?? linkedNodeDiameter, round: !reader };
}

const center = (box: LinkedNodeBox): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

function boundary(box: LinkedNodeBox, toward: Point): Point {
  const c = center(box), dx = toward.x - c.x, dy = toward.y - c.y;
  const scale = box.round
    ? (box.width / 2) / Math.hypot(dx, dy)
    : 1 / Math.max(Math.abs(dx) / (box.width / 2), Math.abs(dy) / (box.height / 2));
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** Clip a bowed relation to each outline and put its label on the curve. */
export function linkedGraphCurve(source: LinkedNodeBox, target: LinkedNodeBox) {
  const a = center(source), b = center(target);
  const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
  if (distance < 0.001) {
    const right = source.x + source.width;
    return { path: `M ${a.x} ${source.y} C ${a.x} ${source.y - 44} ${right + 44} ${source.y - 44} ${right} ${a.y}`,
      labelX: right, labelY: source.y - 24 };
  }
  const bend = Math.min(56, distance * 0.19);
  const control = { x: (a.x + b.x) / 2 - dy / distance * bend, y: (a.y + b.y) / 2 + dx / distance * bend };
  const start = boundary(source, control), end = boundary(target, control);
  return { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
    labelX: (start.x + 2 * control.x + end.x) / 4, labelY: (start.y + 2 * control.y + end.y) / 4 };
}

/** Reserve room for overlapping nodes and open readers without changing saved coordinates. */
export function linkedGraphViewOffsets(nodes: Array<Point & { id: string }>, readers: ReadonlyMap<string, Size> = new Map()) {
  const offsets = new Map<string, number>();
  const placed: LinkedNodeBox[] = [];
  const gap = 18;
  for (const node of [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const box = linkedNodeBox(node, readers.get(node.id));
    // Visit occupied intervals from top to bottom so clearing one cannot re-enter it.
    for (const other of placed) {
      if (box.y >= other.y + other.height || box.y + box.height <= other.y ||
          box.x >= other.x + other.width || box.x + box.width <= other.x) continue;
      if (box.round && other.round) {
        const dx = box.x - other.x;
        if (Math.hypot(dx, box.y - other.y) >= linkedNodeDiameter) continue;
        box.y = other.y + Math.sqrt((linkedNodeDiameter + gap) ** 2 - dx ** 2);
      } else {
        box.y = other.y + other.height + gap;
      }
    }
    if (box.y !== node.y) offsets.set(node.id, box.y - node.y);
    placed.push(box);
    placed.sort((a, b) => a.y - b.y);
  }
  return offsets;
}
