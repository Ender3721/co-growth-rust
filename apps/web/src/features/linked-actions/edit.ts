import { planEdit, type GraphEdit, type Rejection } from "@co-growth/information-core";
import { LINKED_RELATION_LABEL_LIMIT } from "@co-growth/contracts/graph";
import { changeRelation, type RelationAction } from "../../graphRelation";
import { linkedGraphId, type LinkedGraphEdge, type LinkedGraphNode } from "../linked-data";

export type GraphSnapshot = {nodes:LinkedGraphNode[];edges:LinkedGraphEdge[]};
type Change = Exclude<GraphEdit,{type:"addChild"}> |
  {type:"child";parent:string;title:string;content:string} |
  {type:"relation";edge:string;action:RelationAction|{label:string}} |
  {type:"update";node:string;patch:Partial<Pick<LinkedGraphNode,"title"|"content"|"summary"|"tags"|"card_type">>};
type Result = GraphSnapshot & {reason?:Rejection;selection?:string};

// Shared by graph and list editors. Gesture interpretation and auto-layout
// remain in the relevant view. Structural decisions always go through Rust.
export function editGraph(before:GraphSnapshot, command:Change, newId:()=>string=linkedGraphId):Result {
  const {nodes,edges} = before;
  if (command.type === "update") {
    const {node,patch} = command;
    const current = nodes.find(n=>n.id===node);
    if (!current || current.card_id) return before;
    return {nodes:nodes.map(n=>n.id===node ? {...n,...patch} : n), edges};
  }
  if (command.type === "relation") {
    const {edge,action} = command;
    const current = edges.find(e=>e.id===edge);
    if (!current || (typeof action==="object" && (current.label || "")===action.label)) return before;
    const next = edges.map(e=>e.id!==edge ? e : typeof action==="string" ? changeRelation(e,action) :
      {...e,label:action.label.slice(0,LINKED_RELATION_LABEL_LIMIT)});
    return {nodes,edges:next};
  }
  const child = command.type==="child" ? newId() : undefined;
  const result = planEdit(nodes,edges,command.type==="child" ?
    {type:"addChild",parent:command.parent,child:child!} : command);
  if (result.reason) return {...before,reason:result.reason};
  let nextNodes = nodes, nextEdges = edges, selection:string|undefined;
  if (result.removeNode !== undefined) {
    nextNodes = nodes.filter(n=>n.id!==result.removeNode);
    selection = nextNodes[0].id;
  }
  if (command.type==="child" && child) {
    const parent = nodes.find(n=>n.id===command.parent)!;
    nextNodes = [...nodes,{id:child,title:command.title,content:command.content,summary:"",tags:[],card_type:"knowledge",
      x:parent.x,y:parent.y+240}];
    selection = child;
  }
  if (result.removeEdges.size) nextEdges = edges.filter((_,index)=>!result.removeEdges.has(index));
  if (result.addEdge) nextEdges = [...nextEdges,{id:newId(),...result.addEdge}];
  return {nodes:nextNodes,edges:nextEdges,selection};
}
