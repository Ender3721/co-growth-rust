import {agentDisplayNumber, type CanvasAgentIdentity} from "@co-growth/contracts/graph";
import type {CanvasNode,CanvasEdge} from "./types";

// A local sender is a self-reported name. Never turn it into a connection,
// a claim of identity, or a persisted property of the user's card.
export type MessageByline = {node:string; sender:string; to?:string|null; reply_to?:string|null};
export type Speaker = {key:string; name:string; code:string; color:string; cut:number; self:boolean};
export type Byline = {from?:Speaker; to:Speaker[]; parent?:string; inferred?:boolean};
export type Participation = {person:Speaker; sent:string[]; received:string[]};
const colors=["#2264c4","#9a6707","#087d72","#7650be","#b13771","#c45520","#51792e"];
const cuts=[0,1,3,2,4,5,0];

function hash(value:string) {
  let h=0;
  for(let i=0;i<value.length;i++)h=(Math.imul(h,31)+value.charCodeAt(i))>>>0;
  return h;
}
function identity(key:string,name:string,value:number,code="",self=false):Speaker {
  const tone=value%colors.length;
  return {key,name,code,self,color:self?"#566679":colors[tone],
    cut:self?-1:(cuts[tone]+Math.floor(value/colors.length)%6)%6};
}
export function connectionSpeaker(id:string,name:string,number?:number) {
  return identity("agent:"+id,name,number?number-1:hash(id),
    number?agentDisplayNumber(number):id.slice(-6).toUpperCase());
}
export function localSpeaker(name:string,live=true) {
  const self=name==="我"||name.toLowerCase()==="me";
  if(self&&!live)return identity("archive:"+name,name,hash(name));
  return identity(self?"owner":"local:"+name,name,hash(name),"",self);
}
export function localRecipients(to:string|null|undefined,writers:ReadonlySet<string>,live=true) {
  if(!to)return [];
  // Preserve a known compound name. Split a group only if each part is known.
  const parts=to.split(/(?:与|、|,|，| & )/u).map(p=>p.trim());
  const names=!writers.has(to)&&parts.length>1&&parts.every(p=>writers.has(p))?parts:[to];
  const unique=new Map<string,Speaker>();
  for(const name of names){
    const person=localSpeaker(name,live);
    if(!unique.has(person.key))unique.set(person.key,person);
  }
  return [...unique.values()];
}
const asConnection=({id,name,display_no}:CanvasAgentIdentity)=>connectionSpeaker(id,name,display_no);
export const speakerName=(speaker:Speaker)=>[speaker.name,speaker.code].filter(Boolean).join(" · ");

// Old exported room files retained the generated heading and directed reply
// wire, but not the local message table. A title alone is never enough.
const heading=/^([^→\r\n]+?)(?: → ([^→\r\n]+?))? · (进展|提问|回复|决定|待协助|已完成)$/u;
function archived(n:CanvasNode):MessageByline|undefined {
  if(n.type!=="note"||!n.title||n.title.length>160)return;
  const match=heading.exec(n.title);
  if(!match||[match[1],match[2]].some(s=>s&&(s.trim()!==s||Array.from(s).length>32||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s))))return;
  return {node:n.id,sender:match[1],to:match[2]};
}

export function conversation(nodes:readonly CanvasNode[],edges:readonly CanvasEdge[],messages:readonly MessageByline[]=[]){
  const lines=new Map<string,Byline>();
  const live=new Map(messages.map(m=>[m.node,m]));
  const linked=new Map<string,MessageByline>();
  const candidates=new Map<string,MessageByline>();
  const parents=new Map<string,string>();
  for(const node of nodes) {
    if(node.agentAuthor||node.agentRecipient){
      lines.set(node.id,{from:node.agentAuthor?asConnection(node.agentAuthor):undefined,
        to:node.agentRecipient?[asConnection(node.agentRecipient)]:[]});
    }else{
      const known=live.get(node.id);
      if(known)linked.set(node.id,known);
      const m=known??archived(node);
      if(m)candidates.set(node.id,m);
    }
  }
  for(const e of edges){
    if(e.label!=="回复"||!e.directed||e.source===e.target)continue;
    const a=candidates.get(e.source),b=candidates.get(e.target);
    if(!a||!b)continue;
    linked.set(a.node,a);linked.set(b.node,b);
    parents.set(b.node,a.node);
  }
  // A pair of ordinary notes can also look like a conversation. In a mixed
  // canvas require stronger evidence before inferring anything from titles.
  if(!live.size&&candidates.size!==nodes.length&&parents.size<3)linked.clear();
  const writers=new Set([...linked.values()].map(m=>m.sender));
  // A room export may include a standalone decision with no incoming
  // or outgoing wire. Keep it only in an all-message graph with known peers.
  if(linked.size>=2&&candidates.size===nodes.length){
    for(const m of candidates.values()){
      if(writers.has(m.sender)&&m.to&&writers.has(m.to))linked.set(m.node,m);
    }
  }
  for(const m of linked.values()){
    const known=live.has(m.node);
    lines.set(m.node,{from:localSpeaker(m.sender,known),to:localRecipients(m.to,writers,known),
      parent:m.reply_to||parents.get(m.node),inferred:!known});
  }
  const people=new Map<string,Participation>();
  const entry=(person:Speaker)=>{
    let result=people.get(person.key);
    if(!result){ result={person,sent:[],received:[]}; people.set(person.key,result); }
    return result;
  };
  if(lines.size)for(const node of nodes){
    const line=lines.get(node.id);
    if(!line)continue;
    if(line.from)entry(line.from).sent.push(node.id);
    for(const to of line.to)entry(to).received.push(node.id);
  }
  return {lines,people};
}
