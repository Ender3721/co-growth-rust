// A bounded, viewport-independent projection. Keep the persisted IDs on library
// rows, but never include a card body, annotation, URL or attachment in a list.
type Item<T extends string> = {
  id:string; type:T; title:string; x:number; y:number;
  width?:number|null; height?:number|null; media?:readonly unknown[]|null
};
type Link = {source:string;target:string;directed?:boolean};
function picture(media:readonly unknown[]|null|undefined) {
  const raw=media?.find((item:any)=>item?.canvasObject?.version===1) as {canvasObject?:any}|undefined;
  const shape=raw?.canvasObject;
  if(!shape||!Array.isArray(shape.points)||!shape.points.length)return;
  if(shape.kind==="envelope"&&["contour","rectangle"].includes(shape.envelope?.shape)&&
      Array.isArray(shape.envelope?.memberIds)&&shape.envelope.memberIds.length)return null;
  if(!["pen","line","arrow","rectangle","ellipse","diamond","triangle","text","envelope"].includes(shape.kind))return;
  const {kind,viewWidth,viewHeight}=shape;
  if(!Number.isFinite(viewWidth)||!Number.isFinite(viewHeight)||viewWidth<=0||viewHeight<=0)return;
  const pts=shape.points;
  const sample=pts.length<=48?pts:Array.from({length:48},(_,i)=>pts[Math.round(i*(pts.length-1)/47)]);
  if(!sample.every((p:unknown)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))return;
  const paint=(v:unknown,fallback:string)=>typeof v==="string"&&/^(?:#[0-9a-f]{3,8}|transparent)$/i.test(v)?v:fallback;
  const number=(v:unknown,n:number)=>typeof v==="number"&&Number.isFinite(v)?v:n;
  return {version:1 as const,kind,color:paint(shape.color,"#256b5b"),fill:paint(shape.fill,"transparent"),
    strokeWidth:number(shape.strokeWidth,3),fontSize:24,bold:false,italic:false,underline:false,align:"left" as const,layer:0,
    colorOpacity:number(shape.colorOpacity,1),fillOpacity:number(shape.fillOpacity,1),
    lineStyle:["dashed","dotted"].includes(shape.lineStyle)?shape.lineStyle:"solid",
    arrowHead:["filled","double","none"].includes(shape.arrowHead)?shape.arrowHead:"open",
    rotation:number(shape.rotation,0),viewWidth,viewHeight,points:sample};
}

export function graphThumbnail<T extends string>(input:readonly Item<T>[],links:readonly Link[]) {
  const cards=input.flatMap(n=>{
    const drawing=picture(n.media);
    if(drawing===null)return [];
    return [{id:n.id,type:n.type,title:n.title,drawing,x:n.x,y:n.y,width:n.width||320,height:n.height||210}];
  });
  const preview_nodes:typeof cards=[],preview_edges:Link[]=[];
  const result={node_count:cards.length,preview_nodes,preview_edges};
  if(!cards.length)return result;
  const left=Math.min(...cards.map(n=>n.x)),top=Math.min(...cards.map(n=>n.y));
  const width=Math.max(1,...cards.map(n=>n.x+n.width-left));
  const height=Math.max(1,...cards.map(n=>n.y+n.height-top));
  const scale=4096/Math.max(width,height);
  const index=new Map<string,number>(),cells=new Map<number,number>();
  const dense=cards.length>200;
  // Files, SQLite and MySQL enumerate positions differently. Pick
  // representatives and lanes by geometry, independent of storage keys.
  cards.sort((a,b)=>a.x-b.x||a.y-b.y||a.width-b.width||a.height-b.height);
  for(const n of cards){
    const x=n.x-left,y=n.y-top,w=n.width,h=n.height;
    if(dense){
      const cell=Math.min(9,Math.floor((y+h/2)*10/height))*20+Math.min(19,Math.floor((x+w/2)*20/width));
      const existing=cells.get(cell);
      if(existing!==undefined){index.set(n.id,existing);continue;}
      cells.set(cell,preview_nodes.length);
    }
    index.set(n.id,preview_nodes.length);
    const title=Array.from(n.title.replace(/[\u0000-\u001f\u007f-\u009f]/g," ").trim()).slice(0,64).join("");
    preview_nodes.push({...n,title,x:Math.round(x*scale),y:Math.round(y*scale),
      width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale))});
  }
  const candidates:[number,number,boolean][]=[];
  for(const e of links){
    const a=index.get(e.source),b=index.get(e.target);
    if(a===undefined||b===undefined||a===b&&e.source!==e.target)continue;
    candidates.push([a,b,e.directed!==false]);
  }
  if(dense||candidates.length>512)candidates.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||Number(b[2])-Number(a[2]));
  const seen=new Set<number>();
  for(const [a,b,directed] of candidates){
    if(dense){
      const key=a*200+b;
      if(seen.has(key))continue;
      seen.add(key);
    }
    preview_edges.push({source:preview_nodes[a].id,target:preview_nodes[b].id,directed});
    if(preview_edges.length===512)break;
  }
  return result;
}
