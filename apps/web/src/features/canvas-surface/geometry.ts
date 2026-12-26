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
