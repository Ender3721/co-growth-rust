import assert from "node:assert/strict";
import {zipSync} from "fflate";
import {projectCardEnvelopes} from "../src/canvasCardEnvelope";
import {utf8,digest,pack} from "../src/local/cgraph/archive";
import {parseGraph,parseValue,VERSION} from "../src/local/cgraph/format";
import {readDocument,encodeDocument,insertion} from "../src/local/cgraph/document";
import {documentPreview} from "../src/local/cgraph/preview";

import {setUiLanguage} from "../src/i18n";
setUiLanguage("zh-CN");
const photo=utf8("附件内容");
const source=[
  VERSION,'文档 = "d"','图名 = "共享附件"',
  '附件.m1 = '+JSON.stringify({path:"media/m1.txt",name:"注释.txt",bytes:photo.length,sha256:await digest(photo)}),
  "[细节]",'@ a | "重名"','  正文 = "竖线 | \\n[关系]"','  附件 = ["m1"]',
  '@ b | "重名"','  状态 = {"自定":true}','@ c | "孤点"','& e1','  附件 = ["m1"]',
  '+ g | "内层"','  成员 = ["@a","@b"]','+ h | "外层"','  成员 = ["+g","@c"]',
  "[关系]","@ a","  ← 依赖 e1 b","  → 反向 e2 b","  -- 相关 e3 b","  → 自指 e4 a"
].join("\r\n");
const make=(graph:string,media=photo)=>pack(new Map([["graph.txt",utf8(graph)],["media/m1.txt",media]]));
const doc=await readDocument(make(source));
const {preview,previewTitles}=documentPreview(doc);
assert.deepEqual(previewTitles,["重名","重名","孤点"]);
assert(!JSON.stringify(previewTitles).includes("附件内容"));
assert.equal(preview.nodes.length,3);
assert.deepEqual(preview.edges,[[1,0,true],[0,1,true],[0,1,false],[0,0,true]]);
assert(!JSON.stringify(preview).includes("重名"));
const large=await readDocument(make([VERSION,'文档 = "big"','图名 = "密集图"','[细节]',
  ...Array.from({length:800},(_,i)=>'@ id'+i+' | "卡片"'),'[关系]','@ id0',
  ...Array.from({length:799},(_,i)=>'  → 关联 r'+i+' id'+(i+1))].join("\n")));
const {preview:dense,previewTitles:labels}=documentPreview(large);
assert.equal(labels.length,dense.nodes.length);
assert(dense.nodes.length<=200&&dense.nodes.length>1&&dense.edges.length>0&&dense.edges.length<=512);
assert(dense.edges.every(([a,b])=>a<dense.nodes.length&&b<dense.nodes.length));
const first=insertion(doc,true,"library");
assert.deepEqual(insertion(doc,true,"library"),first);
assert.deepEqual(insertion(await readDocument(make(source)),true,"library"),first);
const collision=source.replace('+ g |', '+ cg-file-m1 |').replace('"+g"','"+cg-file-m1"')
  .replace('@ c |','@ cg-group-cg-file-m1 |').replace('"@c"','"@cg-group-cg-file-m1"');
const isolated=insertion(await readDocument(make(collision)),true,"library");
assert.equal(new Set(isolated.nodes.map(n=>n.id)).size,isolated.nodes.length);
assert.deepEqual(insertion(await readDocument(make(collision)),true,"library"),isolated);
const {nodes,edges}=doc.detail;
assert.equal(nodes.length,5);
const projected=projectCardEnvelopes(nodes.map(n=>({id:n.id,position:{x:n.x,y:n.y},measured:{width:n.width,height:n.height},data:{node:n,outlineTitle:undefined as {x:number;y:number;width:number;height:number}|undefined}})));
const [one,two]=projected.flatMap(n=>n.data.outlineTitle?[{x:n.position.x+n.data.outlineTitle.x,y:n.position.y+n.data.outlineTitle.y,...{width:n.data.outlineTitle.width}}]:[]);
assert(Math.abs(one.y-two.y)>=25 || one.x+one.width<=two.x || two.x+two.width<=one.x);
assert.equal(edges.length,4);
assert.equal(nodes.find(n=>n.id==="a")!.content,"竖线 | \n[关系]");
const a=nodes.find(n=>n.id==="a")!;
a.content="新内容\n@ = | \\";
a.x+=51;
const saved=await encodeDocument(doc,{title:"改后",nodes,edges},true);
const copy=await readDocument(saved.bytes);
assert.notEqual(copy.graph.header.文档,"d");
const attached=insertion(copy,true);
assert.equal(attached.nodes.flatMap(n=>n.media??[]).filter(m=>m.fileName==="注释.txt").length,1);
const exported=await encodeDocument(copy,attached,true);
const check=await readDocument(exported.bytes);
assert.equal(check.attachments.length,1);
assert.equal(check.detail.nodes.find(n=>n.id==="a")?.media?.[0].url,"data:application/octet-stream;base64,"+Buffer.from(photo).toString("base64"));
assert.equal(copy.graph.header.图名,"改后");
assert.deepEqual([...copy.attachments[0].body],[...photo]);
assert.deepEqual(copy.graph.nodes.get("b")?.fields.状态,{自定:true});
assert.equal(copy.graph.nodes.get("a")?.fields.正文,a.content);
assert.deepEqual(copy.graph.groups.get("h")?.fields.成员,["@c","+g"]);
assert.equal(copy.graph.edges.get("e1")?.source,"b");
assert.equal(copy.graph.edges.get("e3")?.directed,false);
assert.equal(copy.graph.edges.get("e4")?.target,"a");
assert.equal(copy.graph.edges.size,4);
assert.equal(copy.detail.nodes.find(n=>n.id==="a")!.x-copy.detail.nodes.find(n=>n.id==="b")!.x,a.x-nodes.find(n=>n.id==="b")!.x);
assert.throws(()=>parseValue('{"id":1,"\\u0069d":2}'),/重复/);
assert.throws(()=>parseGraph(source.replace("e3 b","e1 b")),/重复/);
await assert.rejects(readDocument(make(source.replace(VERSION,"Co-Growth CGraph/4"))),/5-draft/);
await assert.rejects(readDocument(utf8(source)),/5-draft/);
await assert.rejects(readDocument(make(source.replace("e1 b","e1 missing"))),/端点/);
await assert.rejects(readDocument(make(source.replace('["@a","@b"]','["+h"]'))),/循环/);
await assert.rejects(readDocument(make(source,utf8("x"))),/损坏/);
await assert.rejects(readDocument(zipSync({"../graph.txt":utf8(source)})),/路径/);
console.log("PASS CGraph/5 round trip, attachment, groups, duplicate titles, directions, invalid files");
