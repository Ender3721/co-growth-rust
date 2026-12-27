export const VERSION="Co-Growth CGraph/5-draft.1";
export type Fields=Record<string,unknown>;
export type Item={id:string;title:string;fields:Fields};
export type Link={id:string;kind:string;source:string;target:string;directed:boolean;fields:Fields};
export type Graph={header:Fields;nodes:Map<string,Item>;edges:Map<string,Link>;groups:Map<string,Item>};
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
    const t=token[0];
    if(t==="{"||t==="["){
      requireValue(stack.length<40,"属性嵌套过深。");stack.push(new Set());
    }else if(t==="}"||t==="]")stack.pop();
    else if(t.endsWith(":")){
      const name=JSON.parse(t.slice(0,-1)),keys=stack[stack.length-1];
      requireValue(keys&&!keys.has(name)&&name!=="__proto__","属性名重复或无效。");keys.add(name);
    }
  }
  try{return JSON.parse(input,(_,v)=>{
    if(typeof v==="number"&&(!Number.isFinite(v)||(Number.isInteger(v)&&!Number.isSafeInteger(v))))throw Error();
    return v;
  });}catch{throw Error("属性需要完整的 JSON 值。");}
}
export function parseGraph(value:string):Graph{
  const lines=value.replace(/^\uFEFF/,"").split(/\r?\n/);
  requireValue(lines[0]?.trim()===VERSION,"不支持这个图文档版本。只接受 CGraph/5-draft.1，原文件未修改。");
  const header=fields(),nodes=new Map<string,Item>(),groups=new Map<string,Item>(),edges=new Map<string,Link>();
  const edgeFields=new Map<string,Fields>(),sections=new Set<string>(),heads=new Set<string>();
  let current:Fields|undefined=header,section="",from="";
  for(let i=1;i<lines.length;i++){
    const line=lines[i].trim();
    if(!line||line.startsWith("#"))continue;
    try{
      if(line==="[关系]"||line==="[细节]"){
        requireValue(!sections.has(line),"分段重复。");
        section=line; sections.add(line);current=undefined;continue;
      }
      if(section==="[关系]"){
        const head=/^@\s+([^\s|]+)(?:\s*\|.*)?$/.exec(line);
        if(head){
          from=head[1];requireValue(validId(from)&&!heads.has(from),"关系的起点重复或无效。");heads.add(from);continue;
        }
        const m=/^(→|←|--)\s+(\S+)\s+(\S+)\s+([^\s|]+)(?:\s*\|.*)?$/.exec(line);
        requireValue(m&&from,"关系行需要方向、类型、边 ID 和另一端的 ID。");
        const [,dir,kind,id,other]=m;
        requireValue(validId(id)&&validId(other)&&!edges.has(id),"连线 ID 重复或无效。");
        const [source,target]=dir==="←"?[other,from]:[from,other];
        edges.set(id,{id,kind,source,target,directed:dir!=="--",fields:fields()});continue;
      }
      if(section==="[细节]"&&/^[+@&]/.test(line)){
        const m=/^([@+&])\s+([^\s|]+)(?:\s*\|\s*(.*))?$/.exec(line);
        requireValue(m&&validId(m[2]),"标识无效。");
        const [,tag,id,name]=m;current=fields();
        if(tag==="&"){
          requireValue(name===undefined&&!edgeFields.has(id),"连线细节重复或无效。");
          edgeFields.set(id,current);
        }else{
          const table=tag==="@"?nodes:groups;
          requireValue(!table.has(id),"重复标识 "+id);
          const title=parseValue(name??"");
          requireValue(typeof title==="string","名称必须用双引号包围。");
          table.set(id,{id,title,fields:current});
        }
        continue;
      }
      const eq=line.indexOf("="),key=line.slice(0,eq).trim();
      requireValue(current&&eq>0&&key&&key!=="__proto__"&&!has(current,key),"属性重复或位置无效。");
      current[key]=parseValue(line.slice(eq+1));
    }catch(e){throw Error("graph.txt 第 "+(i+1)+" 行 · "+(e instanceof Error?e.message:"格式错误"));}
  }
  requireValue(sections.size===2,"缺少关系段或细节段。");
  requireValue(typeof header.图名==="string"&&typeof header.文档==="string"&&header.文档.trim(),"缺少文档 ID 或图名。");
  requireValue(header.必需特性==null||Array.isArray(header.必需特性)&&header.必需特性.length===0,"文档需要未支持的特性，已停止打开以保护原件。");
  for(const k of heads)requireValue(nodes.has(k),"关系缺少节点 "+k);
  for(const e of edges.values())requireValue(nodes.has(e.source)&&nodes.has(e.target),"连线 "+e.id+" 的端点不存在。");
  for(const [k,attrs] of edgeFields){
    const edge=edges.get(k);requireValue(edge,"连线细节没有对应的关系 "+k);edge.fields=attrs;
  }
  for(const [name,n] of [["节点",nodes.size],["关系",edges.size],["包络",groups.size]] as const)
    requireValue(header[name]===undefined||header[name]===n,name+"数量与图文档不符。");
  return {header,nodes,edges,groups};
}

const quote=(v:unknown)=>JSON.stringify(v);
export function graphText({header,nodes,groups,edges}:Graph){
  const lines=[VERSION];
  function properties(attrs:Fields,indent="  "){
    for(const [k,v] of Object.entries(attrs))if(v!==undefined)lines.push(indent+k+" = "+quote(v));
  }
  properties({...header,节点:nodes.size,关系:edges.size,包络:groups.size},"");
  lines.push("","[关系]");
  const adj=new Map([...nodes.keys()].map(id=>[id,[] as Link[]]));
  for(const e of edges.values()){adj.get(e.source)!.push(e);adj.get(e.target)!.push(e);}
  const byId=(a:{id:string},b:{id:string})=>a.id<b.id?-1:a.id>b.id?1:0;
  const time=(n:Item)=>typeof n.fields.创建时间==="string"?Date.parse(n.fields.创建时间)||Infinity:Infinity;
  const order=[...nodes.values()].sort((a,b)=>adj.get(b.id)!.length-adj.get(a.id)!.length||time(a)-time(b)||byId(a,b));
  const seen=new Set<string>();
  for(const n of order){
    const all=adj.get(n.id)!;
    if(all.every(e=>seen.has(e.id)))continue;
    lines.push("@ "+n.id+" | "+quote(n.title)+" | "+all.length);
    for(const e of all.sort(byId)){
      if(seen.has(e.id))continue;
      seen.add(e.id);
      const out=e.source===n.id,other=out?e.target:e.source;
      lines.push("  "+[!e.directed?"--":out?"→":"←",e.kind,e.id,other,"|",quote(nodes.get(other)!.title)].join(" "));
    }
    lines.push("");
  }
  lines.push("[细节]");
  for(const n of nodes.values()){lines.push("@ "+n.id+" | "+quote(n.title));properties(n.fields);lines.push("");}
  for(const e of edges.values())if(Object.keys(e.fields).length){lines.push("& "+e.id);properties(e.fields);lines.push("");}
  for(const g of groups.values()){lines.push("+ "+g.id+" | "+quote(g.title));properties(g.fields);lines.push("");}
  return lines.join("\n")+"\n";
}
