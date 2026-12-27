// Shared by drawing objects and module groups. Coordinates are in the canvas, never DOM pixels.
export type Shape={x:number;y:number;width?:number|null;height?:number|null};
export type Corner="nw"|"ne"|"sw"|"se";
export type SizeRange={minWidth:number;minHeight:number;maxWidth?:number;maxHeight?:number};
export function objectBounds(nodes: readonly Shape[]) {
  const x = Math.min(...nodes.map(n => n.x)), y = Math.min(...nodes.map(n => n.y));
  return {x, y, width: Math.max(...nodes.map(n => n.x + (n.width || 24))) - x,
    height: Math.max(...nodes.map(n => n.y + (n.height || 24))) - y};
}
export function resizeObjectGroup<T extends Shape>(nodes: readonly T[], target: ReturnType<typeof objectBounds>): T[] {
  const box = objectBounds(nodes), sx = target.width / box.width, sy = target.height / box.height;
  if (![sx, sy].every(value => Number.isFinite(value) && value > 0)) return [...nodes];
  return nodes.map(node => ({...node, x: target.x + (node.x-box.x)*sx, y: target.y + (node.y-box.y)*sy,
    width: Math.max(24, (node.width || 24)*sx), height: Math.max(24, (node.height || 24)*sy)}));
}

export function resizeFromCorner<T extends Shape>(origin:readonly T[],corner:Corner,dx:number,dy:number,
  range:SizeRange={minWidth:24,minHeight:24},uniform=false):T[]{
  if(!origin.length)return [];
  const b=objectBounds(origin),west=corner.includes("w"),north=corner.includes("n");
  const minX=Math.min(1,Math.max(...origin.map(n=>range.minWidth/(n.width||24))));
  const minY=Math.min(1,Math.max(...origin.map(n=>range.minHeight/(n.height||24))));
  const maxX=Math.max(1,range.maxWidth?Math.min(...origin.map(n=>range.maxWidth!/(n.width||24))):5000/b.width);
  const maxY=Math.max(1,range.maxHeight?Math.min(...origin.map(n=>range.maxHeight!/(n.height||24))):5000/b.height);
  let sx=1+(west?-dx:dx)/b.width,sy=1+(north?-dy:dy)/b.height;
  if(uniform){
    sx=sy=Math.max(minX,minY,Math.min(maxX,maxY,Math.abs(sx-1)>Math.abs(sy-1)?sx:sy));
  }
  const width=b.width*Math.min(maxX,Math.max(minX,sx)),height=b.height*Math.min(maxY,Math.max(minY,sy));
  return resizeObjectGroup(origin,{x:west?b.x+b.width-width:b.x,y:north?b.y+b.height-height:b.y,width,height});
}

type Point = [number, number];

function corners(left: number, top: number, right: number, bottom: number): Point[] {
  return [[left, top], [right, top], [right, bottom], [left, bottom]];
}

// A taut outline around the outer card corners. Interior and collinear corners
// drop out, including when cards overlap or sit entirely inside another card.
function convexHull(points: Point[]) {
  points.sort(([x, y], [otherX, otherY]) => x - otherX || y - otherY);
  function half(sorted: Point[]) {
    const chain: Point[] = [];
    for (const p of sorted) {
      while (chain.length >= 2) {
        const a = chain[chain.length - 2], b = chain[chain.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop(); // The other half supplies the endpoint.
    return chain;
  }
  const lower = half(points);
  return lower.concat(half(points.reverse()));
}

// The stored card binding and the module map both derive their outline from
// live member boxes. Only the allowance for a title and nested groups differs.
export function envelopeGeometry(bounds:readonly {x:number;y:number;width:number;height:number}[],
  shape:"rectangle"|"contour",padding={x:18,top:18,bottom:18}){
  const left=Math.min(...bounds.map(r=>r.x))-padding.x, top=Math.min(...bounds.map(r=>r.y))-padding.top;
  const right=Math.max(...bounds.map(r=>r.x+r.width))+padding.x, bottom=Math.max(...bounds.map(r=>r.y+r.height))+padding.bottom;
  const outline = shape === "rectangle"
    ? corners(left, top, right, bottom)
    : convexHull(bounds.flatMap(r => corners(r.x-padding.x,r.y-padding.top,r.x+r.width+padding.x,r.y+r.height+padding.bottom)));
  const points = outline.map(([x, y]): Point => [x - left, y - top]);
  return {left,top,width:right-left,height:bottom-top,points};
}
