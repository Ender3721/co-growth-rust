import {flowPlanSchema,flowRequestSchema,type FlowPlan,type FlowRequest} from "@co-growth/contracts/graph";
import {objectOf} from "../../canvasObjects";
import {parseRichMarkdown} from "../../richMarkdown";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";
import type {Graph} from "./format";

// The bilingual graph vocabulary already preserves namespaced extensions.
// Classic copies carry this field inertly, so converting back restores the plan.
export const flowKey="CoGrowth.Flow";
export function readPlan(graph:Graph):FlowPlan|undefined{
  const value=graph.header[flowKey];
  if(value===undefined)return {version:1,nodes:[],edges:[]};
  const parsed=flowPlanSchema.safeParse(value);
  return parsed.success?parsed.data:undefined;
}
export function scope(draft:CanvasDraft):CanvasDraft{
  const nodes=draft.nodes.filter(n=>!objectOf(n));
  const ids=new Set(nodes.map(n=>n.id));
  return {title:draft.title,nodes,edges:draft.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};
}
export function currentPlan(plan:FlowPlan,draft:CanvasDraft):FlowPlan{
  const nodes=new Set(draft.nodes.map(n=>n.id)),edges=new Set(draft.edges.map(e=>e.id));
  return {version:1,nodes:plan.nodes.filter(n=>nodes.has(n.id)),edges:plan.edges.filter(e=>edges.has(e.id))};
}
export function writePlan(graph:Graph,plan:FlowPlan|undefined,draft:CanvasDraft){
  // Older versions can still edit a document with a newer plan. Never replace
  // an unfamiliar plan or drop its unknown properties while saving a card.
  if(!plan)return;
  const live=currentPlan(plan,draft);
  if(live.nodes.length||live.edges.length)graph.header[flowKey]=live;
  else delete graph.header[flowKey];
}
// The card editor stores Markdown, including escapes it inserts when typing
// literal punctuation. Use the editor's parser, keeping line breaks and labels
// but never passing link destinations or embedded image bytes to the runner.
function flowText(source:string){
  const doc=parseRichMarkdown(source);
  return doc.textBetween(0,doc.content.size,"\n",leaf=>{
    if(leaf.type.name==="hard_break")return "\n";
    if(leaf.type.name==="image")return leaf.attrs.alt||"";
    return leaf.attrs.raw||"";
  });
}

// Comparing just these fields lets the player ignore dragging, styling and
// edits to ordinary cards, without parsing Markdown on every canvas change.
export function flowSource(draft:CanvasDraft,plan:FlowPlan){
  const cards=new Map(draft.nodes.map(n=>[n.id,n]));
  const lines=new Map(draft.edges.map(e=>[e.id,e]));
  const edges=plan.edges.map(({id,port})=>{
    const line=lines.get(id);
    if(!line)throw Error(t("连线已删除，请重新打开运行设置。"));
    return {id,port,source:line.source,target:line.target,directed:line.directed!==false};
  });
  const incoming=new Set(edges.filter(e=>e.port==="data").map(e=>e.target));
  const nodes=plan.nodes.map(({id,op})=>{
    const card=cards.get(id);
    if(!card)throw Error(t("节点已删除，请重新打开运行设置。"));
    // Never send private notes on unrelated or purely computational cards.
    if(op==="when")return {id,op,text:card.content,signal:card.title};
    return op==="input"||op==="filter"||(op==="frequency"||op==="inbox")&&!incoming.has(id)
      ?{id,op,text:card.content}:{id,op};
  });
  return {nodes,edges};
}

export function flowInput(draft:CanvasDraft,plan:FlowPlan):FlowRequest{
  const {nodes,edges}=flowSource(draft,plan);
  if(!nodes.length)throw Error(t("请至少选择一个节点操作。"));
  const parsed=flowRequestSchema.safeParse({version:1,nodes,edges});
  if(!parsed.success||new TextEncoder().encode(nodes.map(n=>(n.text??"")+(n.signal??"")).join("")).length>65536)
    throw Error(t("一次最多运行 64 个节点、256 条连线，输入合计不超过 64 KB。"));
  for(const node of parsed.data.nodes){
    if(node.text!==undefined)node.text=flowText(node.text);
  }
  return parsed.data;
}
