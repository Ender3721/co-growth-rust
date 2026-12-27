import type {DocumentArchive} from "@co-growth/contracts/graph";
import type {CanvasDraft,CanvasNode} from "../../types";
import {envelopeBinding,objectOf} from "../../canvasObjects";
import {t} from "../../i18n";
import {pack} from "./archive";
import {emptyDocument,encodeDocument,insertion,readDocument,type DocumentData} from "./document";
import {documentKeys,joinDocument,splitDocument,type Bindings} from "./parts";
import {requireValue,type GraphFormat,type Syntax} from "./format";

type Pairs=Map<string,string>;
const invert=(map:Pairs)=>new Map([...map].map(([a,b])=>[b,a]));
const fresh=()=>crypto.randomUUID();
const idFor=(ids:Pairs,key:string)=>ids.get(key)??key;
const move=(row:CanvasNode,ids:Pairs):CanvasNode=>{
  const {id,identity,cardId,collectionCardId,agentAuthor,agentRecipient,generation,canonicalUpdatedAt,...node}=row;
  return {...node,id:idFor(ids,id),parentNodeId:node.parentNodeId?idFor(ids,node.parentNodeId):undefined,
    media:node.media?.map(m=>{
      const shape=m.canvasObject;
      if(!shape)return m;
      const binding=envelopeBinding(shape),annotation=shape.annotation;
      if(binding)return {...m,canvasObject:{...shape,envelope:{...binding,memberIds:binding.memberIds.map(k=>idFor(ids,k))}}};
      if(annotation)return {...m,canvasObject:{...shape,annotation:{...annotation,sourceNodeId:idFor(ids,annotation.sourceNodeId)}}};
      return m;
    })};
};
function translate(draft:CanvasDraft,nodes:Pairs,edges:Pairs):CanvasDraft{
  return {title:draft.title,nodes:draft.nodes.map(n=>move(n,nodes)),
    edges:draft.edges.map(({mergeTarget,...e})=>({...e,id:idFor(edges,e.id),
      source:idFor(nodes,e.source),target:idFor(nodes,e.target)}))};
}
const titleInLibrary=(title:string)=>Array.from(title.trim()||t("未命名画布")).slice(0,240).join("");
const invalid=()=>t("画布位置与图文档不匹配，已保留原件。");

// File IDs are private to one document. Give each new copy its own positions;
// a linked update reuses only this view's verified map, never a library ID
// taken from an untrusted ZIP. The map itself never leaves in an export.
export async function toSpace(saved:DocumentData,previous?:DocumentArchive|null,current?:CanvasDraft) {
  const doc=await readDocument(pack(saved.files));
  const prior=previous?await documentKeys(previous):undefined;
  const keys:Bindings={nodes:new Map(),edges:new Map(),groups:new Map()};
  const existing=new Set(current?.nodes.map(n=>n.id)),lines=new Set(current?.edges.map(e=>e.id));
  const positions=new Map<string,string>();
  const legacy=previous===null?insertion(doc,true,"library"):undefined;
  for(const [i,n] of doc.detail.nodes.entries()){
    const group=doc.envelopes.get(n.id),kind=group?"groups":"nodes",key=group??n.id;
    const old=prior?.[kind].get(key);
    const candidate=legacy?.nodes[i]?.id??key;
    const slot=old??(existing.has(candidate)?candidate:fresh());
    keys[kind].set(key,slot);
    positions.set(n.id,slot);
  }
  for(const id of doc.graph.edges.keys())keys.edges.set(id,prior?.edges.get(id)??(lines.has(id)?id:fresh()));
  const draft=translate(insertion(doc,false),positions,keys.edges);
  draft.title=titleInLibrary(draft.title);
  for(const [i,n] of draft.nodes.entries()){
    const group=doc.envelopes.get(doc.detail.nodes[i].id);
    if(group)n.media=n.media?.map(m=>m.canvasObject?{...m,id:n.id}:m);
  }
  const origin=doc.layout.canvasOrigin;
  if(Array.isArray(origin)&&origin.length===2&&origin.every(v=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<1e7)){
    for(const n of draft.nodes){n.x+=origin[0];n.y+=origin[1];}
  }
  return {draft,document:await splitDocument(doc.files,keys)};
}

function inOrder<T extends {id:string}>(rows:T[],source:Iterable<string>){
  const byId=new Map(rows.map(n=>[n.id,n]));
  const result:T[]=[];
  for(const id of source){
    const row=byId.get(id);
    if(row){result.push(row);byId.delete(id);}
  }
  return result.concat([...byId.values()]);
}
function center(draft:CanvasDraft){
  const cards=draft.nodes.filter(n=>!envelopeBinding(objectOf(n)));
  return cards.length?[(Math.min(...cards.map(n=>n.x))+Math.max(...cards.map(n=>n.x+(n.width??320))))/2,
    (Math.min(...cards.map(n=>n.y))+Math.max(...cards.map(n=>n.y+(n.height??210))))/2]:[0,0];
}
function materialize(doc:DocumentData,keys:Bindings,canvas:CanvasDraft){
  const nodes=invert(keys.nodes),groups=invert(keys.groups);
  const oldGroup=invert(doc.envelopes);
  for(const [slot,key] of groups){
    const id=oldGroup.get(key);
    requireValue(id,invalid());
    nodes.set(slot,id);
  }
  const draft=translate(canvas,nodes,invert(keys.edges));
  const original=insertion(doc,false);
  if(titleInLibrary(original.title)===draft.title)draft.title=original.title;
  draft.nodes=inOrder(draft.nodes,original.nodes.map(n=>n.id));
  draft.edges=inOrder(draft.edges,doc.graph.edges.keys());
  const origin=doc.layout.canvasOrigin;
  if(Array.isArray(origin)&&origin.length===2&&origin.every(v=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<1e7)){
    for(const n of draft.nodes){n.x-=origin[0];n.y-=origin[1];}
  }
  requireValue(new Set(draft.nodes.map(n=>n.id)).size===draft.nodes.length&&
    new Set(draft.edges.map(e=>e.id)).size===draft.edges.length,invalid());
  // Preserve file timestamps and user fields. SQL creation dates, server
  // defaults and derived role classifications are not edits by the author.
  const oldNodes=new Map(original.nodes.map(n=>[n.id,n]));
  for(const n of draft.nodes){
    const was=oldNodes.get(n.id);
    if(!was)continue;
    n.createdAt=was.createdAt;n.updatedAt=was.updatedAt;
    if(!n.sourceTerm&&!was.sourceTerm)n.sourceTerm=was.sourceTerm;
    if(!n.subtitle&&!was.subtitle)n.subtitle=was.subtitle;
    if(!n.comment&&!was.comment)n.comment=was.comment;
    if(doc.envelopes.has(n.id)){
      const before=objectOf(was),now=objectOf(n);
      if(before&&now)n.media=n.media?.map(m=>m.canvasObject?{...m,id:was.media![0].id}:m);
    }
  }
  const oldEdges=new Map(original.edges.map(e=>[e.id,e]));
  for(const e of draft.edges){
    const was=oldEdges.get(e.id);
    // Object storage classifies non-tree wires (including self loops) as
    // relations. This is implicit when the file never specified a role.
    if(was&&was.source===e.source&&was.target===e.target){
      if(!was.role)delete e.role;
      else if(!e.role&&was.role==="structure")e.role=was.role;
    }
    if(was&&e.description===undefined&&was.description!==undefined)e.description=was.description;
  }
  return {draft,original};
}

// Compare just the editable surface. A pure round trip must keep the exact
// source entries, including comments, optional layout, and unknown extensions.
function signature(draft:CanvasDraft){
  const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?
    Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,canonical(x)])):v;
  return JSON.stringify(canonical({title:draft.title,
    nodes:draft.nodes.map(n=>{
      const shape=objectOf(n),binding=envelopeBinding(shape);
      if(binding)return [n.id,n.title,binding,shape?.color,shape?.strokeWidth];
      return [n.id,n.title,n.type,n.content,n.x,n.y,n.width,n.height,n.parentNodeId,n.subtitle||"",n.comment||"",
        !!n.collapsed,!!n.maximized,n.restoreWidth,n.restoreHeight,n.directoryExpanded,!!n.locked,n.sourceTerm||"",n.media??[]];
    }),
    edges:draft.edges.map(e=>[e.id,e.source,e.target,e.label,e.description,e.directed!==false,e.role])}));
}
export async function fromSpace(canvas:CanvasDraft,archive?:DocumentArchive|null,format?:GraphFormat,syntax?:Syntax){
  const source=archive?await joinDocument(archive):undefined;
  const doc=source?.doc??emptyDocument(syntax,format);
  const {draft,original}=source?materialize(doc,source.keys,canvas):{
    draft:translate(canvas,new Map(),new Map()),original:undefined};
  const target=format??doc.graph.format,language=syntax??doc.graph.syntax;
  if(source&&original&&target===doc.graph.format&&language===doc.graph.syntax&&signature(draft)===signature(original))
    return {bytes:source.bytes,format:target,doc};
  const [x,y]=center(draft);
  const prior=doc.layout.canvasOrigin;
  const offset=Array.isArray(prior)&&prior.length===2&&prior.every(v=>typeof v==="number"&&Number.isFinite(v))?prior:[0,0];
  if(!source||x||y||prior)doc.layout.canvasOrigin=[offset[0]+x,offset[1]+y];
  const result=await encodeDocument(doc,draft,target!==doc.graph.format||language!==doc.graph.syntax,language,target);
  return {bytes:result.bytes,format:target,doc:await readDocument(result.bytes)};
}
