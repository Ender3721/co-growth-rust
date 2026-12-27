import type {FlowPlan} from "@co-growth/contracts/graph";
import {partitionGraph} from "../../features/graph-structure";
import type {CanvasDraft} from "../../types";
import {currentPlan} from "./flow";

export type FlowStructure={root:string;name:string;plan:FlowPlan};
export type FlowView=ReturnType<typeof flowView>;

// Use the information core for connectivity only. Retain the original plan
// order and every directed lane for the Rust scheduler, including feedback.
// A descriptive relationship between two workflows carries no data.
export function flowView(draft:CanvasDraft,settings?:FlowPlan){
  const plan=settings?currentPlan(settings,draft):{version:1 as const,nodes:[],edges:[]};
  const cards=new Map(draft.nodes.map(n=>[n.id,n.title.trim()||n.id]));
  const edges=new Map(draft.edges.map(e=>[e.id,e]));
  const ports=new Map(plan.edges.map(e=>[e.id,e.port]));
  const actions=new Map(plan.nodes.map(n=>[n.id,n.op]));
  const links=plan.edges.map(e=>edges.get(e.id)!);
  const ids=new Set(actions.keys()),incoming=new Set<string>();
  for(const line of links){
    // Keep incomplete connections in their own group for endpoint diagnostics.
    ids.add(line.source);ids.add(line.target);
    if(ports.get(line.id)!=="feedback")incoming.add(line.target);
  }
  const groups:FlowStructure[]=[];
  const members=new Map<string,string>();
  const roots=new Map<string,FlowStructure>();
  if(actions.size){
    const {components}=partitionGraph(Array.from(ids,id=>({id})),links);
    for(const component of components){
      const group=new Set(component);
      const nodes=plan.nodes.filter(n=>group.has(n.id));
      if(!nodes.length)continue;
      const sources=nodes.filter(n=>!incoming.has(n.id));
      const root=(sources.find(n=>["input","frequency","inbox"].includes(n.op))??sources[0]??nodes[0]).id;
      const outputs=nodes.filter(n=>n.op==="collect");
      const name=outputs.length?outputs.map(n=>cards.get(n.id)).join(" + "):cards.get(root)!;
      const wires=plan.edges.filter(e=>group.has(edges.get(e.id)!.source));
      const structure:FlowStructure={root,name,plan:{version:1,nodes,edges:wires}};
      groups.push(structure);
      roots.set(root,structure);
      for(const n of nodes)members.set(n.id,root);
    }
  }
  return {cards,edges,ports,actions,groups,roots,members};
}
