import type {DocumentData} from "./document";

// Coordinates are independent of the current viewport. Only the file's saved
// cards and links reach the device catalogue. Envelopes aren't extra cards.
export type Geometry={
  nodes:[x:number,y:number,width:number,height:number][];
  edges:[source:number,target:number,directed:boolean][];
};
export function geometry({detail,graph}:DocumentData):Geometry {
  const nodes:Geometry["nodes"]=[],edges:Geometry["edges"]=[];
  const cards=detail.nodes.filter(n=>graph.nodes.has(n.id));
  if(!cards.length)return {nodes,edges};
  const left=Math.min(...cards.map(n=>n.x)),top=Math.min(...cards.map(n=>n.y));
  const width=Math.max(1,...cards.map(n=>n.x+(n.width??320)-left));
  const height=Math.max(1,...cards.map(n=>n.y+(n.height??210)-top));
  const scale=4096/Math.max(width,height);
  const index=new Map<string,number>(),cells=new Map<number,number>();
  const dense=cards.length>200;
  for(const n of cards){
    const x=n.x-left,y=n.y-top,w=n.width??320,h=n.height??210;
    if(dense){
      // Aggregate crowded regions instead of losing the far end of a large graph.
      const cell=Math.min(9,Math.floor((y+h/2)*10/height))*20+Math.min(19,Math.floor((x+w/2)*20/width));
      const existing=cells.get(cell);
      if(existing!==undefined){index.set(n.id,existing);continue;}
      cells.set(cell,nodes.length);
    }
    index.set(n.id,nodes.length);
    nodes.push([Math.round(x*scale),Math.round(y*scale),Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))]);
  }
  const seen=new Set<number>();
  for(const e of detail.edges){
    const a=index.get(e.source),b=index.get(e.target);
    if(a===undefined||b===undefined||a===b&&e.source!==e.target)continue;
    if(dense){
      const key=a*200+b;
      if(seen.has(key))continue;
      seen.add(key);
    }
    edges.push([a,b,e.directed!==false]);
    if(edges.length===512)break;
  }
  return {nodes,edges};
}
