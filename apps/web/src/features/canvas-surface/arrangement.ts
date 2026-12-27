import {useEffect,useRef,useState} from "react";
import {mergePositions,readPlacement,type Positions,type Box,type SizeRange} from "./index";

export type Group={id:string;name:string;members:string[];folded?:boolean};
type SectionEdit={name?:string;folded?:boolean};
type Board={moved:Positions;groups:Group[];sections?:Record<string,SectionEdit|null>};
type Diagram={nodes:{id:string;x:number;y:number;name:string}[];groups:Group[];sections?:Group[]};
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
      if(!g||typeof g.id!=="string"||typeof g.name!=="string"||!Array.isArray(g.members))continue;
      const members=[...new Set(g.members.filter(id=>ids.has(id)))];
      if(members.length<2)continue;
      groups.push({id:g.id,name:g.name.slice(0,70),members,folded:g.folded===true});
    }
    return {moved:stored.moved,groups,sections:stored.sections};
  }catch{return initial(data);}
}
export function useCanvasArrangement(data:Diagram,scope:string,dimensions:{width:number;height:number},range:SizeRange) {
  const key="cg.diagram.v2."+scope;
  const [board,set]=useState(()=>read(data,key));
  const [preview,draw]=useState<Positions>();
  const [past,remember]=useState<Board[]>([]);
  const [future,ahead]=useState<Board[]>([]);
  const drag=useRef<Positions>({});
  // Section membership follows the current host, including after login.
  // Only user edits are stored. Older layouts get sections without a reset.
  const sections=(data.sections??[]).flatMap(section=>{
    const edit=board.sections?.[section.id];
    if(edit===null)return [];
    const name=typeof edit?.name==="string"&&edit.name.trim()?edit.name.slice(0,70):section.name;
    return [{...section,name,folded:edit?.folded===true}];
  });
  const groups=[...sections,...board.groups];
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
    const first=data.nodes.find(n=>members.has(n.id));
    const name=(first?.name??"组合")+"等 "+members.size+" 项";
    commit({...board,groups:[...board.groups,{id:crypto.randomUUID(),name,members:[...members]}]});
  }
  function change(ids:string[],edit:SectionEdit|null){
    if(!ids.length)return;
    const next={...board.sections};
    for(const g of sections)if(ids.includes(g.id))next[g.id]=edit?{...next[g.id],...edit}:null;
    const custom=board.groups.flatMap(g=>!ids.includes(g.id)?[g]:edit?[{...g,...edit}]:[]);
    commit({...board,groups:custom,sections:next});
  }
  function rename(id:string,title:string){
    const name=title.trim().slice(0,70);
    if(name&&name!==groups.find(g=>g.id===id)?.name)change([id],{name});
  }
  function show(id:string) {
    change(groups.filter(g=>g.folded&&g.members.includes(id)).map(g=>g.id),{folded:false});
  }
  return {boxes,groups,undo,redo,move,draw,group,rename,show,
    ungroup:(id:string)=>change([id],null),fold:(id:string,folded:boolean)=>change([id],{folded}),
    canUndo:past.length>0,canRedo:future.length>0,
    reset:()=>commit(initial(data)),begin:()=>{drag.current={};},
    shift:(changes:Positions)=>{drag.current=mergePositions(drag.current,changes);draw(drag.current);},
    drop:()=>{if(Object.keys(drag.current).length)move(drag.current);drag.current={};}
  };
}
