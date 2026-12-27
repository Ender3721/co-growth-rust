import assert from "node:assert/strict";
import {createCardEnvelope} from "../src/canvasCardEnvelope";
import {createObject,defaultObjectStyle,objectOf} from "../src/canvasObjects";
import {readFile,readdir} from "node:fs/promises";
import {readDocument,emptyDocument,insertion} from "../src/local/cgraph/document";
import {toSpace,fromSpace} from "../src/local/cgraph/exchange";
import {joinDocument} from "../src/local/cgraph/parts";
import {pack,utf8} from "../src/local/cgraph/archive";
import {graphThumbnail} from "@co-growth/information-core";
import {setUiLanguage} from "../src/i18n";
setUiLanguage("zh-CN");
const root=new URL("../../../examples/",import.meta.url);
const list=(await readdir(root)).filter(n=>/\.cgraphx?$/.test(n)&&!n.startsWith("Cordis"));
const same=(a:unknown,b:unknown)=>assert.equal(JSON.stringify(a),JSON.stringify(b));
for(const name of list){
  const raw=new Uint8Array(await readFile(new URL(name,root)));
  const original=await readDocument(raw,name);
  const {draft,document}=await toSpace(original);
  const again=await toSpace(original,document,draft);
  same(again.document,document);
  const independent=await toSpace(original);
  const ids=new Set(draft.nodes.map(n=>n.id));
  assert(!independent.draft.nodes.some(n=>ids.has(n.id)));
  const file=await fromSpace(draft,JSON.parse(JSON.stringify(document)));
  assert.deepEqual(file.doc.files,original.files);
  assert.equal(file.format,original.graph.format);
  const before=graphThumbnail(original.detail.nodes,original.detail.edges);
  const after=graphThumbnail(draft.nodes,draft.edges);
  assert.equal(before.node_count,after.node_count);
  same(before.preview_nodes.map(n=>[n.title,n.x,n.y,n.width,n.height]),after.preview_nodes.map(n=>[n.title,n.x,n.y,n.width,n.height]));
  same(before.preview_edges.map(e=>e.directed),after.preview_edges.map(e=>e.directed));
  const node=draft.nodes.find(n=>n.type==="note"&&!n.media?.some(m=>m.canvasObject))!;
  const prior=node.title;
  node.title="云端 · "+prior;
  node.content+="\n离线编辑";
  const edited=await fromSpace(draft,document);
  const saved=await readDocument(edited.bytes,name);
  const target=saved.detail.nodes.find(n=>n.title===node.title);
  assert.equal(target?.content,node.content);
  assert.equal(saved.graph.syntax,original.graph.syntax);
  assert.deepEqual(saved.graph.header["CoGrowth.Flow"],original.graph.header["CoGrowth.Flow"]);
  assert.deepEqual([...saved.graph.edges.keys()].sort(),[...original.graph.edges.keys()].sort());
  for(const [id,e] of original.graph.edges){
    const actual=saved.graph.edges.get(id)!;
    assert.deepEqual([actual.kind,actual.source,actual.target,actual.directed],[e.kind,e.source,e.target,e.directed]);
    for(const [k,v] of Object.entries(e.fields))assert.deepEqual(actual.fields[k],v);
  }
  for(const a of original.attachments)assert.deepEqual(a.body,saved.attachments.find(b=>a.id===b.id)?.body);
  const back=await toSpace(saved,document,draft);
  assert.equal(back.draft.nodes.find(n=>n.id===node.id)?.title,node.title);
  const broken=structuredClone(document);
  broken.parts[1].hash="0".repeat(64);
  await assert.rejects(joinDocument(broken));
  console.log(name,original.graph.nodes.size,original.graph.edges.size,original.attachments.length);
}
assert(list.length>=8);
const sample=emptyDocument("en","cgraphx");
const draft=insertion(sample,false);
draft.nodes.push({id:"lone",type:"note",title:"独立",content:"文字",x:1234,y:-52,width:120,height:100});
const copy=await fromSpace(draft,null,"cgraphx","en");
const restored=await toSpace(copy.doc);
assert.deepEqual(restored.draft.nodes.map(n=>[n.x,n.y]),[[1234,-52]]);
const text=['Co-Growth CGraphX/1-draft.2','Title = "Extra"','Document = "ext"','CoGrowth.Flow = {"version":99,"new":true}',
  '[Relations]','& ring | a -- a | "Loop"','  Custom = {"test":true}','[Details]','@ a | "One"','  Custom = [1,2,3]'].join("\n");
const test=await readDocument(pack(new Map([["graph.txt",utf8(text)],["more/info.txt",utf8("opaque")]])));
const projected=await toSpace(test);
projected.draft.nodes[0].content="新内容";
const next=(await fromSpace(projected.draft,projected.document)).doc;
assert.deepEqual(next.graph.nodes.get("a")!.fields.Custom,[1,2,3]);
assert.deepEqual(next.graph.header["CoGrowth.Flow"],{version:99,new:true});
assert.deepEqual(next.files.get("more/info.txt"),utf8("opaque"));
assert.equal(next.graph.edges.get("ring")!.directed,false);
// Start from a native workspace as well as a file: the hidden presentation
// state, bindings and attachments must survive an export and fresh import.
const native=insertion(emptyDocument("zh"),false);
native.title="双向测试";
const first={id:"a",title:"父节点",content:"正文",type:"note" as const,comment:"备注",subtitle:"副标题",
  sourceTerm:"来源",x:202.5,y:-303.75,width:411,height:172,locked:true,collapsed:true,maximized:true,
  restoreWidth:314,restoreHeight:303,directoryExpanded:false,
  media:["text/plain","application/octet-stream"].map((mime,i)=>({
    id:"item"+i,kind:"file" as const,title:"附件"+i,fileName:"asset"+i,slot:"bottom" as const,
    url:"data:"+mime+";base64,QUJD",mimeType:mime,storageMode:"data-url" as const,
  }))};
const second={id:"b",title:"子节点",content:"",type:"file" as const,parentNodeId:"a",x:1010,y:991,width:339,height:211};
const drawing=createObject("arrow",[[174,211],[367,684]],defaultObjectStyle);
objectOf(drawing)!.annotation={annotationId:"link",sourceNodeId:"b"};
const envelope=createCardEnvelope("rectangle",[first,second].map(n=>({id:n.id,bounds:n})));
envelope.title="一组";envelope.locked=true;
Object.assign(objectOf(envelope)!,{color:"#123456",fill:"#808001",colorOpacity:.6,fillOpacity:.22,
  layer:-3,lineStyle:"dashed",groupId:"group-a"});
native.nodes.push(first,second,drawing,envelope);
native.edges.push({id:"r",source:"a",target:"b",label:"独立关系",description:"备注",role:"relation",directed:false});
const dates={createdAt:1677322100160,updatedAt:1677325900421};
const output=await fromSpace(native,null,undefined,undefined,dates);
const moment=(n:number)=>new Date(n).toISOString();
assert.equal(output.doc.graph.header.创建时间,moment(dates.createdAt));
assert.equal(output.doc.graph.header.修改时间,moment(dates.updatedAt));
const repeated=await fromSpace(native,null,undefined,"en",dates);
assert.equal(repeated.doc.graph.header.修改时间,output.doc.graph.header.修改时间);
const unchanged=await toSpace(output.doc);
const sameFile=await fromSpace(unchanged.draft,unchanged.document,undefined,undefined,{...dates,updatedAt:Date.now()});
assert.deepEqual(sameFile.bytes,output.bytes);
const separate=await fromSpace(unchanged.draft,unchanged.document,"cgraphx","en",dates);
assert.notEqual(separate.doc.graph.header.文档,output.doc.graph.header.文档);
assert.notEqual(separate.doc.graph.header.创建时间,output.doc.graph.header.创建时间);
assert.equal(separate.doc.graph.header.创建时间,separate.doc.graph.header.修改时间);
assert.equal([...output.doc.files.keys()].filter(name=>name.startsWith("media/")).length,1);
const restoredNative=await toSpace(output.doc);
const locate=(title:string)=>restoredNative.draft.nodes.find(n=>n.title===title)!;
const a=locate(first.title),b=locate(second.title),g=locate(envelope.title);
for(const key of Object.keys(first) as Array<keyof typeof first>){
  if(key!=="id"&&key!=="media")assert.equal(a[key],first[key],key);
}
assert.deepEqual(a.media?.map(m=>m.url),first.media.map(m=>m.url));
assert.equal(b.parentNodeId,a.id);
assert.equal(objectOf(locate(drawing.title))!.annotation?.sourceNodeId,b.id);
assert.deepEqual(objectOf(g)?.envelope?.memberIds,[a.id,b.id]);
assert.equal(g.locked,true);
for(const key of ["color","fill","colorOpacity","fillOpacity","layer","lineStyle","groupId"] as const)
  assert.equal(objectOf(g)?.[key],objectOf(envelope)?.[key],key);
const line=restoredNative.draft.edges[0];
assert.deepEqual([line.source,line.target,line.label,line.description,line.role,line.directed],[a.id,b.id,"独立关系","备注","relation",false]);
objectOf(g)!.layer=-10;g.locked=false;
const editTime=dates.updatedAt+60000;
const changed=await fromSpace(restoredNative.draft,restoredNative.document,undefined,undefined,{...dates,updatedAt:editTime});
assert.equal(changed.doc.graph.header.创建时间,moment(dates.createdAt));
assert.equal(changed.doc.graph.header.修改时间,moment(editTime));
const again=changed.doc.detail.nodes.find(n=>n.title===g.title)!;
assert.equal(objectOf(again)?.layer,-10);
assert.equal(again.locked,false);
const wide=Array.from({length:550},(_,i)=>({id:String(i),type:"note",title:"节点"+i,x:(i%25)*370-1229,y:Math.floor(i/25)*240}));
const denseLines=wide.flatMap((n,i)=>[1,2,3].map(j=>({source:n.id,target:wide[(i+j)%wide.length].id,directed:j!==2})));
const preview=graphThumbnail(wide,denseLines);
assert(preview.preview_nodes.length<=200&&preview.preview_edges.length<=512);
assert.equal(preview.node_count,550);
assert.deepEqual(preview,graphThumbnail([...wide].reverse(),[...denseLines].reverse()));
console.log("graph files exchange passed",list.length);
