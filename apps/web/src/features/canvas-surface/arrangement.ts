import {useEffect,useRef,useState} from "react";
import {mergePositions,readPlacement,type Positions,type Box,type SizeRange} from "./index";

export type Group={id:string;name:string;members:string[];folded?:boolean};
type Board={moved:Positions;groups:Group[]};
type Diagram={nodes:{id:string;x:number;y:number;name:string}[];groups:Group[]};
export function initial(data:Diagram):Board{
  return {moved:{},groups:data.groups};
}
function read(data:Diagram,key:string):Board {
  try {
    const stored=JSON.parse(localStorage.getItem(key)??"null") as Board;
    if(!stored||!Array.isArray(stored.groups)||typeof stored.moved!=="object"||!stored.moved)return initial(data);
    const ids=new Set(data.nodes.map(n=>n.id));
    const groups:Group[]=[];
    for(const g of stored.groups){
      if(typeof g.id!=="string"||typeof g.name!=="string"||!Array.isArray(g.members))continue;
      const members=[...new Set(g.members.filter(id=>ids.has(id)))];
      if(members.length<2)continue;
      for(const id of members)ids.delete(id);
      groups.push({id:g.id,name:g.name.slice(0,70),members,folded:g.folded===true});
    }
    return {moved:stored.moved,groups};
  }catch{return initial(data);}
}
export function useCanvasArrangement(data:Diagram,scope:string,dimensions:{width:number;height:number},range:SizeRange) {
  const key="cg.diagram.v2."+scope;
  const [board,set]=useState(()=>read(data,key));
  const [preview,draw]=useState<Positions>();
  const [past,remember]=useState<Board[]>([]);
  const [future,ahead]=useState<Board[]>([]);
  const drag=useRef<Positions>({});
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(board));}catch{/* Volatile layouts are still usable. */}},[board,key]);
  const boxes=new Map<string,Box>();
  for(const n of data.nodes){
    const p=readPlacement({...board.moved[n.id],...preview?.[n.id]},{id:n.id,x:n.x,y:n.y,...dimensions},range);
    boxes.set(n.id,p);
  }
  function commit(next:Board){
    draw(undefined);remember(b=>[...b.slice(-29),board]);ahead([]);set(next);
  }
  function undo(){
    if(!past.length)return;
    draw(undefined);set(past[past.length-1]);remember(past.slice(0,-1));ahead([board,...future]);
  }
  function redo(){
    if(!future.length)return;
    draw(undefined);set(future[0]);ahead(future.slice(1));remember([...past,board]);
  }
  function move(next:Positions){commit({...board,moved:mergePositions(board.moved,next)});}
  function group(ids:readonly string[]){
    const members=new Set(ids.filter(id=>boxes.has(id)));
    if(members.size<2)return;
    const groups=board.groups.map(g=>({...g,members:g.members.filter(id=>!members.has(id))})).filter(g=>g.members.length>1);
    const first=data.nodes.find(n=>members.has(n.id));
    const name=(first?.name??"组合")+"等 "+members.size+" 项";
    commit({...board,groups:[...groups,{id:crypto.randomUUID(),name,members:[...members]}]});
  }
  function ungroup(id:string){commit({...board,groups:board.groups.filter(g=>g.id!==id)});}
  function fold(id:string,value:boolean){commit({...board,groups:board.groups.map(g=>g.id===id?{...g,folded:value}:g)});}
  function show(id:string) {
    const folded=board.groups.find(g=>g.folded&&g.members.includes(id));
    if(folded)fold(folded.id,false);
  }
  return {boxes,groups:board.groups,undo,redo,move,draw,group,ungroup,fold,show,
    canUndo:past.length>0,canRedo:future.length>0,
    reset:()=>commit(initial(data)),begin:()=>{drag.current={};},
    shift:(changes:Positions)=>{drag.current=mergePositions(drag.current,changes);draw(drag.current);},
    drop:()=>{if(Object.keys(drag.current).length)move(drag.current);drag.current={};}
  };
}
