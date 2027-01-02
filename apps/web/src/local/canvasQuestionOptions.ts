import type {CanvasDetail,CanvasNode} from "../types";
import {promoteCanvasHtmlFences} from "../features/canvas-generation";
import {readCanvasHtmlEmbedEnabled} from "../canvasHtmlPreference";

export function excerpt(text:string,limit=4000){
  const cut=text.slice(0,limit);
  return /[\uD800-\uDBFF]$/.test(cut)?cut.slice(0,-1):cut;
}

// Only one unambiguous parent chain can be a conversation. Stop at merges,
// private/locked cards and unrelated notes, regardless of visual arrow direction.
export function precedingAnswers(canvas:CanvasDetail|undefined,source?:CanvasNode){
  if(!canvas||!source||source.locked)return [];
  const path:string[]=[],seen=new Set([source.id]);
  let current:CanvasNode|undefined=source;
  while(current&&path.length<3){
    const child:CanvasNode=current;
    const incoming=canvas.edges.filter(e=>e.target===child.id&&e.directed!==false&&(!e.role||e.role==="structure"));
    const parents=new Set<string>(incoming.map(e=>e.source));
    if(child.parentNodeId)parents.add(child.parentNodeId);
    if(parents.size!==1)break;
    const [id]=parents;
    if(seen.has(id))break;
    seen.add(id);
    current=canvas.nodes.find(node=>node.id===id);
    if(!current||current.locked||!["qa","explanation"].includes(current.type))break;
    path.unshift(excerpt([current.sourceTerm||current.title,current.content].filter(Boolean).join("\n")));
  }
  return path;
}

export function branchQuote(turns:string[]){
  const values=turns.filter(Boolean).slice(-4);
  // Reserve space for the newest answer even when the older replies are long.
  let remaining=4000-2*Math.max(0,values.length-1);
  return values.map((value,i)=>{
    const part=excerpt(value,Math.floor(remaining/(values.length-i)));
    remaining-=part.length;
    return part;
  }).join("\n\n");
}

const htmlIntent=/(?:html|网页|内嵌).{0,20}(?:图|绘|展示|可视化|演示|draw|visuali[sz]e|render)|(?:图|绘|展示|可视化|演示|draw|visuali[sz]e|render).{0,20}(?:html|网页|内嵌)/i;
const htmlRule="请在回答正文的 html 代码块中提供完整的 <!doctype html> 文档，包含 html、body 标签，使用内联样式和图形，不引用外部资源。";
export function htmlHint(question:string,userHint:string){
  const requested=readCanvasHtmlEmbedEnabled()&&htmlIntent.test(question)&&!/(?:不要|不用|禁止|无需|避免|no |without ).{0,8}(?:html|网页|内嵌)/i.test(question);
  if(!requested)return {hint:userHint,requested,tooLong:false};
  const hint=[userHint,htmlRule].filter(Boolean).join("\n");
  return {hint,requested,tooLong:hint.length>500};
}

export function prepareAnswer(content:string,htmlRequested:boolean){
  const plain=content.replace(/^(\x60\x60\x60)html-preview(?=\s|$)/gim,"$1html");
  if(!htmlRequested)return plain;
  const trimmed=plain.trim();
  const source=/^<!doctype\s+html\b/i.test(trimmed)&&/<\/html\s*>$/i.test(trimmed)?
    "\x60\x60\x60html\n"+trimmed+"\n\x60\x60\x60":plain;
  const result=promoteCanvasHtmlFences(source);
  return result.length<=12000?result:plain;
}
