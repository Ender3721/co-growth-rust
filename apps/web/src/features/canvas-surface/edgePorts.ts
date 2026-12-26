export type CanvasCardBounds = { x: number; y: number; width: number; height: number };
export type CanvasPortSide = "left" | "right" | "top" | "bottom";

function port(bounds: CanvasCardBounds, side: CanvasPortSide) {
  return {
    side,
    x: bounds.x + (side === "left" ? 0 : side === "right" ? bounds.width : bounds.width / 2),
    y: bounds.y + (side === "top" ? 0 : side === "bottom" ? bounds.height : bounds.height / 2)
  };
}

// Prefer facing sides with space between the cards; use the shorter pair when
// both axes are separated. This depends only on saved positions and live sizes.
export function canvasEdgePorts(source: CanvasCardBounds, target: CanvasCardBounds) {
  const dx = target.x + target.width / 2 - source.x - source.width / 2;
  const dy = target.y + target.height / 2 - source.y - source.height / 2;
  const gapX = Math.abs(dx) - (source.width + target.width) / 2;
  const gapY = Math.abs(dy) - (source.height + target.height) / 2;
  const vertical = gapY >= 0
    ? gapX < 0 || dx * dx + gapY * gapY < gapX * gapX + dy * dy
    : gapX < 0 && Math.abs(dy) / (source.height + target.height) > Math.abs(dx) / (source.width + target.width);
  return vertical
    ? { source: port(source, dy < 0 ? "top" : "bottom"), target: port(target, dy < 0 ? "bottom" : "top") }
    : { source: port(source, dx < 0 ? "left" : "right"), target: port(target, dx < 0 ? "right" : "left") };
}

// Keep the source at its highlighted text, but enter the target from the side
// facing that anchor. A fixed left target makes leftward links wrap around it.
export function canvasTextEdgePorts(source: CanvasCardBounds, target: CanvasCardBounds, anchorY: number) {
  const side = target.x + target.width / 2 < source.x + source.width / 2 ? "left" : "right";
  const start = { ...port(source, side), y: Math.max(source.y, Math.min(source.y + source.height, anchorY)) };
  const targetSide = start.x <= target.x ? "left"
    : start.x >= target.x + target.width ? "right"
    : start.y <= target.y ? "top"
    : start.y >= target.y + target.height ? "bottom"
    : side === "left" ? "right" : "left";
  return { source: start, target: port(target, targetSide) };
}

type PortBox=CanvasCardBounds&{id:string};
type PortLink={provider:string;consumer:string;label:string;required:boolean;port:string|null;active:boolean};
type InputPort={id:string;consumer:string;name:string;required:boolean;providers:string[];connected:string[]};
export type Side=CanvasPortSide;
export type Pin={id:string;input?:string;type:"source"|"target";side:Side;name:string;fixed:boolean;optional:boolean;live:boolean;at:number;rank:number};
export type PortPair<T>={key:string;from:Pin;to:Pin;route:T};


// Distribute inputs on each side by peer position. A port can feed several
// targets on the same side. Passive, fixed handles never accept edits.
export function layoutDiagramPorts<T extends PortLink>(ports:readonly InputPort[],layout:Map<string,PortBox>,links:T[]){
  const pins=new Map<string,Pin[]>(),paths:PortPair<T>[]=[];
  function put(id:string,p:Pin,other:PortBox){
    const list=pins.get(id)??[];
    const old=list.find(t=>t.id===p.id);
    if(old)return old;
    p.rank=p.side==="left"||p.side==="right"?other.y+other.height/2:other.x+other.width/2;
    const self=layout.get(id)!;
    const limit=Math.max(2,Math.floor((p.side==="left"||p.side==="right"?self.height:self.width)/16));
    if(p.fixed&&list.filter(t=>t.side===p.side).length>=limit){
      const seen=list.find(t=>t.fixed&&t.side===p.side&&t.type===p.type);
      if(seen)return seen;
    }
    list.push(p);pins.set(id,list);return p;
  }
  for(const route of links){
    const a=layout.get(route.provider),b=layout.get(route.consumer);
    if(!a||!b)continue;
    const pair=canvasEdgePorts(a,b);
    const out=pair.source.side,input=pair.target.side;
    const key=JSON.stringify([route.provider,route.consumer,route.port]);
    const base={name:route.label,optional:!!route.port&&!route.required,live:route.active,fixed:!route.port,at:0,rank:0};
    const from=put(a.id,{...base,type:"source",side:out,id:route.port?"out-"+out:"fixed-out-"+out},b);
    const to=put(b.id,{...base,type:"target",side:input,id:route.port?"in-"+route.port:"fixed-in-"+input,input:route.port??undefined},a);
    paths.push({key,from,to,route});
  }
  for(const p of ports){
    const n=layout.get(p.consumer);
    if(!n||pins.get(n.id)?.some(t=>t.input===p.id))continue;
    put(n.id,{id:"in-"+p.id,name:p.name,type:"target",side:"top",input:p.id,live:!!p.connected.length,
      fixed:false,optional:!p.required,at:0,rank:0},n);
  }
  for(const [id,box]of layout){
    if(ports.some(p=>p.providers.includes(id))&&!pins.get(id)?.some(t=>t.type==="source"&&!t.fixed))
      put(id,{id:"out-bottom",name:"输出",type:"source",side:"bottom",fixed:false,optional:false,live:false,at:0,rank:0},box);
    const list=pins.get(id)??[];
    for(const side of new Set(list.map(p=>p.side))){
      const group=list.filter(p=>p.side===side).sort((a,b)=>a.rank-b.rank||a.id.localeCompare(b.id));
      for(const [i,p]of group.entries())p.at=(i+1)/(group.length+1)*100;
    }
  }
  return {pins,paths};
}
