import {t} from "../../i18n";
import {CANVAS_EDGE_LIMIT,CANVAS_NODE_LIMIT,type CanvasDetail,type CanvasDraft,type CanvasNode,type CanvasMedia} from "../../types";
import {createCardEnvelope} from "../../canvasCardEnvelope";
import {objectOf,objectMedia,envelopeBinding} from "../../canvasObjects";
import {canvasEdgeSchema,documentDates,type DocumentDates} from "@co-growth/contracts/graph";
import {digest,pack,unpack,text,utf8} from "./archive";
import {flowKey,readPlan,writePlan} from "./plan";
import {parseGraph,graphText,parseValue,isRecord,requireValue,type Fields,type Graph,type GraphFormat,type Syntax} from "./format";

const rec=(v:unknown):Fields=>isRecord(v)?v:{};
const str=(v:unknown)=>typeof v==="string"?v:"";
const list=(v:unknown)=>Array.isArray(v)?v:[];
const pair=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length===2&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7);
const bodyKey=(f:Fields)=>["正文","行为","说明"].find(k=>typeof f[k]==="string")??"正文";
export type Attachment={id:string;name:string;mime:string;body:Uint8Array;description:string};
export type DocumentData={graph:Graph;layout:Fields;files:Map<string,Uint8Array>;detail:CanvasDetail;
  attachments:Attachment[];envelopes:Map<string,string>};

async function attachments(header:Fields,files:Map<string,Uint8Array>){
  const items:Attachment[]=[];
  for(const [k,v] of Object.entries(header))if(k.startsWith("附件.")){
    const f=rec(v),path=str(f.path),body=files.get(path);
    requireValue(path.startsWith("media/")&&body&&body.length===f.bytes&&await digest(body)===str(f.sha256).toLowerCase(),t("附件缺失或已损坏 · {0}",k));
    items.push({id:k.slice(3),name:str(f.name)||path,mime:str(f.mime),body,description:str(f.description)});
  }
  return items;
}
const mediaType=(mime:string)=>/^[\w.+-]+\/[\w.+-]+$/.test(mime)?mime:"application/octet-stream";
function dataURL(asset:Attachment){
  let raw="";
  for(let i=0;i<asset.body.length;i+=24576)raw+=String.fromCharCode(...asset.body.subarray(i,i+24576));
  const mime=mediaType(asset.mime);
  return "data:"+mime+";base64,"+btoa(raw);
}
// Only generated file and outline IDs need a stable projection for repeated
// pushes. Never derive identity from content or reuse an existing card ID.
function projectedId(key:string,used:Set<string>){
  let id=key;
  for(let i=used.size;!id||utf8(id).length>64||/[\x00-\x1f]/.test(id)||used.has(id);i++)id="cg-auto-"+i;
  used.add(id);
  return id;
}
export function insertion(doc:DocumentData,withFiles:boolean,target:"paste"|"library"="paste"):CanvasDraft{
  const {canvas,edges,nodes}=doc.detail;
  const copy={title:canvas.title,nodes,edges};
  if(!withFiles)return copy;
  // The library stores a data URL on each card. Put each original on only one
  // of its referring cards, including a source card for an edge-only reference.
  const cardFiles=new Map<string,CanvasMedia[]>();
  const ids=new Set(nodes.filter(n=>doc.graph.nodes.has(n.id)&&!objectOf(n)).map(n=>n.id));
  const mediaIds=new Set(nodes.flatMap(n=>n.media?.map(m=>m.id)??[]));
  for(const a of doc.attachments){
    const card=[...doc.graph.nodes.values()].find(n=>ids.has(n.id)&&list(n.fields.附件).includes(a.id));
    const edge=[...doc.graph.edges.values()].find(e=>ids.has(e.source)&&list(e.fields.附件).includes(a.id));
    const id=card?.id??edge?.source??ids.values().next().value;
    requireValue(id,t("没有可接收附件的卡片。"));
    const files=cardFiles.get(id)??[];
    const url=dataURL(a);
    if(!nodes.some(n=>n.media?.some(m=>m.url===url)))
      files.push({id:target==="library"?projectedId("cg-file-"+a.id,mediaIds):crypto.randomUUID(),kind:"file",title:a.name,url,slot:"bottom",storageMode:"data-url",
        fileName:a.name,mimeType:a.mime,size:a.body.length});
    cardFiles.set(id,files);
  }
  const nodeIds=new Set(nodes.filter(n=>!doc.envelopes.has(n.id)).map(n=>n.id));
  return {...copy,nodes:nodes.map(n=>{
    const group=doc.envelopes.get(n.id);
    if(target==="library"&&group){
      const id=projectedId("cg-group-"+group,nodeIds);
      const media=n.media?.map(m=>m.canvasObject?{...m,id:projectedId("cg-outline-"+group,mediaIds)}:m);
      return {...n,id,media};
    }
    return cardFiles.has(n.id)?{...n,media:[...n.media??[],...cardFiles.get(n.id)!]}:n;
  })};
}
function cardFields(f:Fields,resolve:(id:string)=>string):Partial<CanvasNode>{
  const n=rec(f.画布卡片),type=str(n.type);
  const media=list(n.media).map(m=>isRecord(m)&&typeof m.附件==="string"?{...m,url:resolve(m.附件)}:m);
  for(const m of media){
    requireValue(isRecord(m)&&typeof m.id==="string"&&typeof m.title==="string"&&
      ["link","image","pdf","audio","video","text","file"].includes(str(m.kind))&&
      (m.url===""||/^(?:data:|https?:\/\/)/i.test(str(m.url))),t("卡片素材格式不支持。"));
    requireValue(!m.canvasObject||objectOf({media:[m as CanvasMedia]} as CanvasNode),t("绘图对象无效。"));
  }
  return {type:(["note","source","qa","explanation","folder","file"].includes(type)?type:"note") as CanvasNode["type"],
    media,comment:str(n.comment),subtitle:str(n.subtitle),locked:n.locked===true,collapsed:n.collapsed===true,
    maximized:n.maximized===true,restoreWidth:typeof n.restoreWidth==="number"?n.restoreWidth:undefined,
    restoreHeight:typeof n.restoreHeight==="number"?n.restoreHeight:undefined,
    directoryExpanded:typeof n.directoryExpanded==="boolean"?n.directoryExpanded:undefined,
    sourceTerm:str(n.sourceTerm)||undefined,createdAt:str(n.createdAt)||undefined,updatedAt:str(n.updatedAt)||undefined};
}
export async function readDocument(data:Uint8Array,name?:string):Promise<DocumentData>{
  const files=unpack(data),graph=parseGraph(text(files.get("graph.txt")!));
  if(name!==undefined)requireValue(name.toLowerCase().endsWith("."+graph.format),t("文件扩展名与图文档内容不符，应为 .{0}。",graph.format));
  const raw=files.get("layout.json"),layout=raw?parseValue(text(raw)):{version:1};
  requireValue(isRecord(layout)&&layout.version===1,t("不支持这个布局版本。"));
  requireValue(graph.nodes.size+graph.groups.size<=CANVAS_NODE_LIMIT&&graph.edges.size<=CANVAS_EDGE_LIMIT,t("文档超出画布容量。"));
  const assets=await attachments(graph.header,files);
  const urls=new Map<string,string>();
  let total=0;
  const resolve=(id:string)=>{
    const a=assets.find(a=>a.id===id);
    requireValue(a,t("卡片缺少附件。"));
    total+=a.body.length;
    requireValue(total<=64*1024*1024,t("图文档引用的卡片素材过大。"));
    if(!urls.has(id))urls.set(id,dataURL(a));
    return urls.get(id)!;
  };
  for(const v of [...graph.nodes.values(),...graph.edges.values()]){
    const refs=v.fields.附件;
    requireValue(refs===undefined||(Array.isArray(refs)&&refs.every(id=>assets.some(a=>a.id===id))),t("附件引用无效 · {0}",v.id));
  }
  const detail:CanvasDetail={canvas:{id:crypto.randomUUID(),title:str(graph.header.图名),version:1,canvas_type:"knowledge_discovery"},nodes:[],edges:[]};
  const nodes=new Map<string,CanvasNode>(),ln=rec(layout.nodes);
  let next=0;
  const fixed=Object.values(ln).map(n=>rec(n).pos).filter(pair);
  const origin=fixed.length?Math.max(...fixed.map(p=>p[0]))+680:0;
  for(const {id,title,fields} of graph.nodes.values()){
    const {pos,size}=rec(ln[id]);
    const [x,y]=pair(pos)?pos:[origin+next%4*370,Math.floor(next++/4)*270];
    const [width,height]=pair(size)&&size.every(n=>n>0)?size:[320,210];
    const parent=str(rec(fields.画布卡片).parentNodeId);
    const node:CanvasNode={id,title,content:str(fields[bodyKey(fields)]),type:"note",...cardFields(fields,resolve),
      parentNodeId:graph.nodes.has(parent)?parent:undefined,x,y,width,height};
    nodes.set(id,node);detail.nodes.push(node);
  }
  const checked=new Set<string>();
  for(const n of nodes.values()){
    const path=new Set<string>();
    let parent:CanvasNode|undefined=n;
    while(parent&&!checked.has(parent.id)){
      requireValue(!path.has(parent.id),t("卡片出现循环引用。"));path.add(parent.id);
      parent=nodes.get(parent.parentNodeId??"");
    }
    for(const id of path)checked.add(id);
  }
  for(const e of graph.edges.values()){
    const label=typeof e.fields.标签==="string"?e.fields.标签:e.kind;
    const description=typeof e.fields.说明==="string"?e.fields.说明:undefined;
    const checked=canvasEdgeSchema.safeParse({...rec(e.fields.画布连线),id:e.id,source:e.source,target:e.target,label,description,directed:e.directed});
    requireValue(checked.success,t("连线属性无效 · {0}",e.id));
    detail.edges.push({...checked.data,id:e.id});
  }
  const envelopes=new Map<string,string>(),resolved=new Map<string,string[]>();
  const collect=(id:string,stack=new Set<string>()):string[]=>{
    const group=graph.groups.get(id);
    requireValue(group&&!stack.has(id)&&stack.size<64,t("包络循环嵌套或不存在 · {0}",id));
    if(resolved.has(id))return resolved.get(id)!;
    stack.add(id);
    const ids=new Set<string>();
    for(const member of list(group.fields.成员)){
      const ref=str(member),key=ref.slice(1);
      if(ref.startsWith("+"))for(const node of collect(key,stack))ids.add(node);
      else{requireValue(ref.startsWith("@")&&nodes.has(key),t("包络引用无效 · {0}",id));ids.add(key);}
    }
    stack.delete(id);
    requireValue(ids.size>0,t("包络缺少成员 · {0}",id));
    const result=[...ids];resolved.set(id,result);return result;
  };
  for(const g of graph.groups.values()){
    const members=collect(g.id).map(id=>{const n=nodes.get(id)!;return {id,bounds:{x:n.x,y:n.y,width:n.width!,height:n.height!}};});
    const shape=rec(rec(layout.groups)[g.id]).shape==="rectangle"?"rectangle":"contour";
    const node=createCardEnvelope(shape,members.length===1?[...members,...members]:members);
    const binding=envelopeBinding(objectOf(node))!;
    if(members.length===1)binding.memberIds=[members[0].id];
    node.title=g.title;
    const style=rec(rec(layout.groups)[g.id]),color=str(style.color);
    const inset=list(style.padding);
    if(inset.length===4&&inset.every(v=>v===inset[0])&&Number.isFinite(inset[0]))binding.padding=inset[0];
    const strokeWidth=typeof style.strokeWidth==="number"?Math.min(12,Math.max(1,style.strokeWidth)):1.6;
    // The outline is derived from its members. Its style, stacking order and
    // lock are user choices, independent of the generated polygon.
    const saved=rec(style.canvasStyle);
    const appearance={...objectOf(node)!,strokeWidth,color:/^#[a-f\d]{6}$/i.test(color)?color:"#318573"};
    if(typeof saved.fill==="string"&&/^(?:transparent|#[a-f\d]{3,8})$/i.test(saved.fill))appearance.fill=saved.fill;
    if(typeof saved.layer==="number"&&Number.isFinite(saved.layer))appearance.layer=saved.layer;
    if(typeof saved.groupId==="string")appearance.groupId=saved.groupId;
    for(const key of ["fillOpacity","colorOpacity"] as const){
      const v=saved[key];
      if(typeof v==="number"&&v>=0&&v<=1)appearance[key]=v;
    }
    if(saved.lineStyle==="solid"||saved.lineStyle==="dashed"||saved.lineStyle==="dotted")appearance.lineStyle=saved.lineStyle;
    node.locked=saved.locked===true;
    node.media=objectMedia(node,appearance);
    envelopes.set(node.id,g.id);detail.nodes.unshift(node);
  }
  return {detail,graph,layout,files,attachments:assets,envelopes};
}
export function emptyDocument(syntax:Syntax="zh",format:GraphFormat="cgraph"):DocumentData{
  const graph:Graph={format,syntax,header:{文档:crypto.randomUUID(),创建时间:new Date().toISOString(),必需特性:[],编码:"UTF-8"},nodes:new Map(),edges:new Map(),groups:new Map()};
  return {graph,layout:{version:1},files:new Map(),attachments:[],envelopes:new Map(),
    detail:{canvas:{id:crypto.randomUUID(),title:syntax==="en"?"Untitled":"未命名",canvas_type:"knowledge_discovery",version:1},nodes:[],edges:[]}};
}
const entries=(map:Map<string,unknown>)=>Object.fromEntries(map);
export async function encodeDocument(doc:DocumentData,draft:CanvasDraft,asCopy=false,syntax:Syntax=doc.graph.syntax,format:GraphFormat=doc.graph.format,plan=readPlan(doc.graph),dates?:DocumentDates){
  const old=doc.graph;
  requireValue(asCopy||format===old.format,t("转换格式时请另存副本。"));
  const saved=dates&&!asCopy?documentDates.parse(dates):undefined;
  const modified=new Date(saved?.updatedAt??Date.now()).toISOString();
  const header:Fields={...old.header,图名:draft.title,修改时间:modified};
  if(asCopy){
    header.文档=crypto.randomUUID();
    header.创建时间=modified;
  } else if(saved&&(!doc.files.has("graph.txt")||header.创建时间===undefined)){
    header.创建时间=new Date(saved.createdAt).toISOString();
  }
  const graph:Graph={format,syntax,header,nodes:new Map(),edges:new Map(),groups:new Map()};
  writePlan(graph,plan,draft);
  const shapes=new Map<string,Fields>(),paths=new Map<string,Fields>(),frames=new Map<string,Fields>();
  const cards=draft.nodes.filter(n=>!envelopeBinding(objectOf(n)));
  const cx=cards.length?(Math.min(...cards.map(n=>n.x))+Math.max(...cards.map(n=>n.x+(n.width??320))))/2:0;
  const cy=cards.length?(Math.min(...cards.map(n=>n.y))+Math.max(...cards.map(n=>n.y+(n.height??210))))/2:0;
  const reverse=new Map<string,string[]>();
  function refs(f:Fields,ref:string){
    for(const id of list(f.附件)){
      if(!reverse.has(id))reverse.set(id,[]);
      reverse.get(id)!.push(ref);
    }
  }
  const files=new Map(doc.files);
  const known=new Map<string,string>(),byHash=new Map<string,string>();
  for(const {id,mime} of doc.attachments){
    const fields=rec(header["附件."+id]),hash=str(fields.sha256).toLowerCase();
    known.set(mediaType(mime)+"|"+hash,id);
    byHash.set(hash,str(fields.path));
  }
  async function storeMedia(m:CanvasMedia,linked:Set<string>){
    const match=/^data:([\w.+-]+\/[\w.+-]+);base64,/i.exec(m.url);
    if(!match)return m;
    const body=Uint8Array.from(atob(m.url.slice(match[0].length)),c=>c.charCodeAt(0));
    const sha256=await digest(body);
    const key=match[1]+"|"+sha256;
    let id=known.get(key);
    if(!id){
      id="m"+crypto.randomUUID().replace(/-/g,"");
      const ext=/\.[a-z0-9]{1,10}$/i.exec(m.fileName||m.title)?.[0]??"";
      const path=byHash.get(sha256)??"media/"+id+ext;
      files.set(path,body);known.set(key,id);byHash.set(sha256,path);
      header["附件."+id]={name:m.fileName||m.title,mime:match[1],path,bytes:body.length,sha256,description:m.title};
    }
    linked.add(id);
    return {...m,url:undefined,附件:id};
  }
  for(const node of cards){
    const {id,title,content,x,y,width,height,identity,cardId,collectionCardId,agentAuthor,agentRecipient,generation,canonicalUpdatedAt,...properties}=node;
    const f:Fields={...old.nodes.get(id)?.fields};
    f[bodyKey(f)]=content;
    const prev=rec(f.画布卡片);
    const priorMedia=new Set(list(prev.media).map(m=>str(rec(m).附件)));
    const linked=new Set<string>(list(f.附件).filter(id=>!priorMedia.has(id)));
    const media=[];
    for(const m of properties.media??[])media.push(await storeMedia(m,linked));
    if(linked.size||f.附件)f.附件=[...linked];
    f.画布卡片={...prev,...properties,media};
    graph.nodes.set(id,{id,title,fields:f});refs(f,"@"+id);
    shapes.set(id,{...rec(rec(doc.layout.nodes)[id]),pos:[x-cx,y-cy],size:[width??320,height??210]});
  }
  const editorPaths={...rec(doc.layout.edges)};
  for(const e of draft.edges){
    const prev=old.edges.get(e.id);
    const kind=prev?.kind??(/^[^\s|]+$/u.test(e.label)?e.label:syntax==="en"?"related":"关联");
    const f:Fields={...prev?.fields};
    if(prev&&prev.source!==prev.target&&prev.source===e.target&&prev.target===e.source){
      // A port stays on its own card. Route points follow the new traversal.
      delete f.源端口;delete f.目标端口;
      if("源端口" in prev.fields)f.目标端口=prev.fields.源端口;
      if("目标端口" in prev.fields)f.源端口=prev.fields.目标端口;
      const path=rec(editorPaths[e.id]);
      if(Array.isArray(path.via))editorPaths[e.id]={...path,via:[...path.via].reverse()};
    }
    if(e.role||e.mergeTarget||f.画布连线)f.画布连线={...rec(f.画布连线),role:e.role,mergeTarget:e.mergeTarget};
    if(e.label!==kind||"标签" in f)f.标签=e.label;
    if(e.description!==undefined){
      requireValue(f.说明===undefined||typeof f.说明==="string",t("连线 {0} 的说明含有非文本数据，已保留原件。",e.id));
      f.说明=e.description;
    }else if(typeof f.说明==="string")delete f.说明;
    requireValue(graph.nodes.has(e.source)&&graph.nodes.has(e.target),t("请先移除连接到包络本身的连线。"));
    graph.edges.set(e.id,{id:e.id,source:e.source,target:e.target,directed:e.directed!==false,kind,fields:f});
    refs(f,"&"+e.id);
    const path={...rec(editorPaths[e.id])};
    if(Array.isArray(path.via))path.via=path.via.map(p=>pair(p)?[p[0]-cx,p[1]-cy]:p);
    paths.set(e.id,path);
  }
  const envelopes=new Map<string,string>();
  for(const n of draft.nodes)if(envelopeBinding(objectOf(n)))envelopes.set(n.id,doc.envelopes.get(n.id)??n.id);
  const ids=new Set(envelopes.values());
  for(const n of draft.nodes){
    const binding=envelopeBinding(objectOf(n));if(!binding)continue;
    const id=envelopes.get(n.id)!,prior=old.groups.get(id);
    const live=binding.memberIds.filter(k=>graph.nodes.has(k));
    if(!live.length)continue;
    const kept=list(prior?.fields.成员).filter(m=>str(m).startsWith("+")&&ids.has(m.slice(1)));
    const nested=new Set(kept.flatMap(m=>draft.nodes.flatMap(node=>envelopes.get(node.id)===m.slice(1)?envelopeBinding(objectOf(node))?.memberIds??[]:[])));
    const members=[...live.filter(k=>!nested.has(k)).map(k=>"@"+k),...kept];
    graph.groups.set(id,{id,title:n.title,fields:{...prior?.fields,成员:members}});
    const {color,strokeWidth,layer,groupId,fill,fillOpacity,colorOpacity,lineStyle}=objectOf(n)!;
    const prev=rec(rec(doc.layout.groups)[id]);
    const canvasStyle={...rec(prev.canvasStyle),layer,groupId,fill,fillOpacity,colorOpacity,lineStyle,locked:n.locked};
    frames.set(id,{...prev,shape:binding.shape,color,strokeWidth,canvasStyle,...(binding.padding!=null&&{padding:Array(4).fill(binding.padding)})});
  }
  for(const key of Object.keys(header))if(key.startsWith("附件."))
    header[key]={...rec(header[key]),refs:reverse.get(key.slice(3))??[]};
  // Coordinates on disk are relative to the centre. Keep the offset on
  // the saved representation only, so repeated saves in the same editor
  // never accumulate it.
  const [ox,oy]=pair(doc.layout.canvasOrigin)?doc.layout.canvasOrigin:[0,0];
  const layout={...doc.layout,canvasOrigin:[ox+cx,oy+cy],nodes:entries(shapes),edges:entries(paths),groups:entries(frames)};
  // Comments are legal outside JSON fields. Keep them when regenerating a
  // changed document, including files written by a different editor.
  const source=doc.files.get("graph.txt");
  const comments=source?text(source).split(/\r?\n/).filter(line=>line.trimStart().startsWith("#")):[];
  const written=graphText(graph);
  const first=written.indexOf("\n")+1;
  files.set("graph.txt",utf8(comments.length?written.slice(0,first)+comments.join("\n")+"\n"+written.slice(first):written));
  files.set("layout.json",utf8(JSON.stringify(layout,null,2)));
  const bytes=pack(files);
  const verified=await readDocument(bytes);
  requireValue(JSON.stringify(verified.graph.header[flowKey])===JSON.stringify(header[flowKey]),t("运行设置保存校验不一致。"));
  requireValue(verified.detail.nodes.length===draft.nodes.length&&verified.detail.edges.length===draft.edges.length,t("保存校验不一致。"));
  for(const e of graph.edges.values()){
    const read=verified.graph.edges.get(e.id);
    requireValue(read&&read.source===e.source&&read.target===e.target&&read.directed===e.directed&&read.kind===e.kind
      &&read.fields.标签===e.fields.标签&&JSON.stringify(read.fields.说明)===JSON.stringify(e.fields.说明),t("连线 {0} 的保存校验不一致。",e.id));
  }
  // The active editor keeps its original coordinate system. Only the file
  // above is recentered, so subsequent saves apply the offset exactly once.
  const editorLayout={...doc.layout,edges:editorPaths};
  return {bytes,graph,envelopes,files,attachments:verified.attachments,editorLayout};
}
