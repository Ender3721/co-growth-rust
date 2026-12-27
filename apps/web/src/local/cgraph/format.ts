import {t} from "../../i18n";
import {dialects,property,versionLine,type GraphFormat,type Syntax} from "./syntax";
export type {GraphFormat,Syntax} from "./syntax";
export const VERSION=dialects.zh.version;
export const EN_VERSION=dialects.en.version;
export type Fields=Record<string,unknown>;
export type Item={id:string;title:string;fields:Fields};
export type Link={id:string;kind:string;source:string;target:string;directed:boolean;fields:Fields};
export type Graph={format:GraphFormat;syntax:Syntax;header:Fields;nodes:Map<string,Item>;edges:Map<string,Link>;groups:Map<string,Item>};
export function requireValue(ok:unknown,message:string):asserts ok {if(!ok)throw Error(message);}
export const isRecord=(v:unknown):v is Fields=>!!v&&typeof v==="object"&&!Array.isArray(v);
const validId=(v:string)=>/^[^\s|@&+=\x00-\x1f]{1,64}$/u.test(v)&&!["__proto__","constructor","prototype"].includes(v);
const fields=():Fields=>Object.create(null);
const has=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);

// JSON.parse alone accepts duplicate keys. Inspect quoted keys and nesting
// before decoding, including equivalent spellings such as a and \u0061.
export function parseValue(input:string):unknown{
  const stack:Set<string>[]=[];
  for(const token of input.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)){
    const part=token[0];
    if(part==="{"||part==="["){
      requireValue(stack.length<40,t("属性嵌套过深。"));stack.push(new Set());
    }else if(part==="}"||part==="]")stack.pop();
    else if(part.endsWith(":")){
      const name=JSON.parse(part.slice(0,-1)),keys=stack[stack.length-1];
      requireValue(keys&&!keys.has(name)&&name!=="__proto__",t("属性名重复或无效。"));keys.add(name);
    }
  }
  try{return JSON.parse(input,(_,v)=>{
    if(typeof v==="number"&&(!Number.isFinite(v)||(Number.isInteger(v)&&!Number.isSafeInteger(v))))throw Error();
    return v;
  });}catch{throw Error(t("属性需要完整的 JSON 值。"));}
}
export function parseGraph(value:string):Graph{
  const lines=value.replace(/^\uFEFF/,"").split(/\r?\n/);
  const version=lines[0]?.trim();
  const format=version===dialects.zh.extended||version===dialects.en.extended?"cgraphx":"cgraph";
  const syntax=version===versionLine(format,"zh")?"zh":version===versionLine(format,"en")?"en":undefined;
  requireValue(syntax,t("支持 CGraph/5-draft.1、5-draft.2 和 CGraphX/1-draft.1、1-draft.2，原文件未修改。"));
  const {relations,details}=dialects[syntax];
  const header=fields(),nodes=new Map<string,Item>(),groups=new Map<string,Item>(),edges=new Map<string,Link>();
  const edgeFields=new Map<string,Fields>(),sections=new Set<string>(),heads=new Set<string>();
  let current:Fields|undefined=header,section="",from="";
  for(let i=1;i<lines.length;i++){
    const line=lines[i].trim();
    if(!line||line.startsWith("#"))continue;
    try{
      if(line===relations||line===details){
        requireValue(!sections.has(line),t("分段重复。"));
        section=line; sections.add(line);current=undefined;continue;
      }
      // An X record owns its properties. Never split the quoted type on a pipe,
      // or combine records by endpoints, labels or direction.
      if(section===relations&&format==="cgraphx"&&line.startsWith("&")){
        const m=/^&\s+([^\s|]+)\s*\|\s*([^\s|]+)\s+(→|--)\s+([^\s|]+)\s*\|\s*(.+)$/.exec(line);
        requireValue(m,t("关系行应写成 & 关系ID | 起点 → 终点 | \"类型\"。"));
        const [,id,source,dir,target,rawKind]=m,kind=parseValue(rawKind);
        requireValue([id,source,target].every(validId)&&!edges.has(id),t("连线 ID 重复或无效。"));
        requireValue(typeof kind==="string"&&/^\S+$/u.test(kind),t("关系类型不能为空或包含空白。"));
        current=fields();
        edges.set(id,{id,source,target,kind,directed:dir!=="--",fields:current});
        continue;
      }
      if(section===relations&&format==="cgraph"){
        const head=/^@\s+([^\s|]+)(?:\s*\|.*)?$/.exec(line);
        if(head){
          from=head[1];requireValue(validId(from)&&!heads.has(from),t("关系的起点重复或无效。"));heads.add(from);continue;
        }
        const m=/^(→|←|--)\s+(\S+)\s+(\S+)\s+([^\s|]+)(?:\s*\|.*)?$/.exec(line);
        requireValue(m&&from,t("关系行需要方向、类型、边 ID 和另一端的 ID。"));
        const [,dir,kind,id,other]=m;
        requireValue(validId(id)&&validId(other)&&!edges.has(id),t("连线 ID 重复或无效。"));
        const [source,target]=dir==="←"?[other,from]:[from,other];
        edges.set(id,{id,kind,source,target,directed:dir!=="--",fields:fields()});continue;
      }
      if(section===details&&/^[+@&]/.test(line)){
        const m=/^([@+&])\s+([^\s|]+)(?:\s*\|\s*(.*))?$/.exec(line);
        requireValue(m&&validId(m[2]),t("标识无效。"));
        const [,tag,id,name]=m;current=fields();
        if(tag==="&"){
          requireValue(format==="cgraph"&&name===undefined&&!edgeFields.has(id),t("连线细节重复或无效。"));
          edgeFields.set(id,current);
        }else{
          const table=tag==="@"?nodes:groups;
          requireValue(!table.has(id),t("重复标识 {0}",id));
          const title=parseValue(name??"");
          requireValue(typeof title==="string",t("名称必须用双引号包围。"));
          table.set(id,{id,title,fields:current});
        }
        continue;
      }
      const eq=line.indexOf("="),key=line.slice(0,eq).trim();
      requireValue(current&&eq>0&&key&&key!=="__proto__",t("属性重复或位置无效。"));
      const [name,value]=property(syntax,"decode",current===header,key,parseValue(line.slice(eq+1)));
      requireValue(!has(current,name),t("属性重复或位置无效。"));
      current[name]=value;
    }catch(e){throw Error(t("graph.txt 第 {0} 行 · {1}",i+1,e instanceof Error?e.message:t("格式错误")));}
  }
  requireValue(sections.size===2,t("缺少关系段或细节段。"));
  requireValue(typeof header.图名==="string"&&typeof header.文档==="string"&&header.文档.trim(),t("缺少文档 ID 或图名。"));
  requireValue(header.必需特性==null||Array.isArray(header.必需特性)&&header.必需特性.length===0,t("文档需要未支持的特性，已停止打开以保护原件。"));
  for(const k of heads)requireValue(nodes.has(k),t("关系缺少节点 {0}",k));
  for(const e of edges.values())requireValue(nodes.has(e.source)&&nodes.has(e.target),t("连线 {0} 的端点不存在。",e.id));
  for(const [k,attrs] of edgeFields){
    const edge=edges.get(k);requireValue(edge,t("连线细节没有对应的关系 {0}",k));edge.fields=attrs;
  }
  for(const [name,n] of [["节点",nodes.size],["关系",edges.size],["包络",groups.size]] as const)
    requireValue(header[name]===undefined||header[name]===n,t("{0}数量与图文档不符。",name==="节点"?t("节点"):name==="关系"?t("关系"):t("包络")));
  return {format,syntax,header,nodes,edges,groups};
}

const quote=(v:unknown)=>JSON.stringify(v);
export function graphText({format,syntax,header,nodes,groups,edges}:Graph){
  const {relations,details}=dialects[syntax];
  const lines:string[]=[versionLine(format,syntax)];
  function properties(attrs:Fields,isHeader=false){
    const indent=isHeader?"":"  ";
    for(const [k,v] of Object.entries(attrs))if(v!==undefined){
      const [name,value]=property(syntax,"encode",isHeader,k,v);
      lines.push(indent+name+" = "+quote(value));
    }
  }
  properties({...header,节点:nodes.size,关系:edges.size,包络:groups.size},true);
  lines.push("",relations);
  if(format==="cgraphx"){
    for(const e of edges.values()){
      lines.push(["&",e.id,"|",e.source,e.directed?"→":"--",e.target,"|",quote(e.kind)].join(" "));
      properties(e.fields);
      lines.push("");
    }
  }else writeAdjacency(lines,nodes,edges);
  lines.push(details);
  for(const n of nodes.values()){lines.push("@ "+n.id+" | "+quote(n.title));properties(n.fields);lines.push("");}
  if(format==="cgraph")for(const e of edges.values())if(Object.keys(e.fields).length){lines.push("& "+e.id);properties(e.fields);lines.push("");}
  for(const g of groups.values()){lines.push("+ "+g.id+" | "+quote(g.title));properties(g.fields);lines.push("");}
  return lines.join("\n")+"\n";
}

function writeAdjacency(lines:string[],nodes:Graph["nodes"],edges:Graph["edges"]){
  const adj=new Map([...nodes.keys()].map(id=>[id,[] as Link[]]));
  for(const e of edges.values()){adj.get(e.source)!.push(e);adj.get(e.target)!.push(e);}
  const byId=(a:{id:string},b:{id:string})=>a.id<b.id?-1:a.id>b.id?1:0;
  const time=(n:Item)=>typeof n.fields.创建时间==="string"?Date.parse(n.fields.创建时间)||Infinity:Infinity;
  const order=[...nodes.values()].sort((a,b)=>adj.get(b.id)!.length-adj.get(a.id)!.length||time(a)-time(b)||byId(a,b));
  const seen=new Set<string>();
  for(const n of order){
    const all=adj.get(n.id)!;
    // Legacy "--" has no leftward spelling. Emit it from its original source
    // so ports and endpoint-specific metadata survive conversion to X and back.
    const pending=all.filter(e=>!seen.has(e.id)&&(e.directed||e.source===n.id));
    if(!pending.length)continue;
    lines.push("@ "+n.id+" | "+quote(n.title)+" | "+all.length);
    for(const e of pending.sort(byId)){
      if(seen.has(e.id))continue;
      seen.add(e.id);
      const out=e.source===n.id,other=out?e.target:e.source;
      lines.push("  "+[!e.directed?"--":out?"→":"←",e.kind,e.id,other,"|",quote(nodes.get(other)!.title)].join(" "));
    }
    lines.push("");
  }
}
