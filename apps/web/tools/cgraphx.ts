import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {setUiLanguage} from "../src/i18n";
import {digest,pack,utf8,text,unpack} from "../src/local/cgraph/archive";
import {emptyDocument,readDocument,encodeDocument,insertion} from "../src/local/cgraph/document";
import {graphText,parseGraph,VERSION} from "../src/local/cgraph/format";
import {versionLine} from "../src/local/cgraph/syntax";
import {duplicateCanvasClipboard,selectCanvasClipboard} from "../src/canvasClipboard";

setUiLanguage("zh-CN");
const fixture=(name:string)=>new URL("../../../examples/"+name,import.meta.url);
const x=versionLine("cgraphx","zh");
const source=[
  x,'文档 = "mentoring-demo"','图名 = "导师与学生"',"","[关系]",
  '& r1 | A → B | "指导"','  说明 = "导师每周和学生一起复盘实验。"',
  '& r2 | A → B | "资助"','  说明 = "导师从课题经费中支付材料费。"',
  '& r3 | B → A | "反馈"','  说明 = "学生把实验结果和遇到的问题发给导师。"',
  "","[细节]",'@ A | "A · 导师"','  正文 = "提供研究指导和项目经费。"',
  '@ B | "B · 学生"','  正文 = "做实验，记录结果和疑问。"',""
].join("\n");
const layout={version:1,nodes:{A:{pos:[-420,-96],size:[270,192]},B:{pos:[150,-96],size:[270,192]}}};
const make=(s:string)=>pack(new Map([["graph.txt",utf8(s)],["layout.json",utf8(JSON.stringify(layout))]]));
const bytes=make(source);
const sample=await readDocument(bytes);
for(const name of ["CGraph.zh-CN.md","CGraph.md"]){
  const guide=await readFile(new URL("../../../docs/"+name,import.meta.url),"utf8");
  const example=guide.replace(/\r\n/g,"\n").match(/^\x60{3}text\n(Co-Growth CGraphX\/1-draft\.[12]\n[\s\S]+?)\n\x60{3}/m);
  assert(example);
  const doc=await readDocument(make(example[1]));
  assert.deepEqual(doc.detail.edges.map(e=>[e.source,e.target]),[["A","B"],["A","B"],["B","A"]]);
  assert(doc.detail.edges.every(e=>e.description));
}
const raw=(data:Uint8Array)=>text(unpack(data).get("graph.txt")!);
assert.equal(sample.graph.format,"cgraphx");
assert.deepEqual(sample.detail.edges.map(e=>[e.source,e.target,e.label]),[["A","B","指导"],["A","B","资助"],["B","A","反馈"]]);
if(process.argv.includes("--examples")){
  await writeFile(fixture("mentoring.zh-CN.cgraphx"),bytes);
  await writeFile(fixture("mentoring.zh-CN.cgraph"),make(graphText({...sample.graph,format:"cgraph"})));
}
for(const format of ["cgraphx","cgraph"] as const){
  const file=await readFile(fixture("mentoring.zh-CN."+format));
  const doc=await readDocument(file,"test."+format.toUpperCase());
  assert.equal(doc.graph.format,format);
  assert.deepEqual(doc.detail.edges,sample.detail.edges);
}
await assert.rejects(readDocument(bytes,"wrong.cgraph"),/扩展名/);
await assert.rejects(encodeDocument(sample,insertion(sample,false),false,"zh","cgraph"),/另存/);
for(const bad of [
  source.replace("r2","r1"),source.replace("A → B","missing → B"),
  source.replace("r2 | A","r2 | __proto__"),source.replace("反馈","too many"),
  source.replace("A → B","A ↔ B"),source.replace("A → B","A ← B"),
  source.replace("说明 =", '说明 = "1"\n  说明 ='),source.replace(x,VERSION),
  source.replace(x,"Co-Growth CGraphX/2"),source+"\n& r1\n  标签 = \"duplicate\""
])assert.throws(()=>parseGraph(bad));
const media=utf8("one attachment for both edges");
const rich=source.replace("[关系]",'附件.m = '+JSON.stringify({path:"media/e.txt",bytes:media.length,sha256:await digest(media)})+
  '\n[关系]\n& r4 | A → B | "指导"\n  说明 = "第二次指导"\n  附件 = ["m"]\n  备注 = {"x":2}'+
  '\n& r5 | B -- A | "同行"\n  源端口 = "b"\n  目标端口 = "a"\n  附件 = ["m"]'+
  '\n& r6 | A → A | "检查"\n& r7 | B -- B | "复查"')+
  '\n@ C | "孤点"\n+ g | "小组"\n  成员 = ["@A","@B"]\n';
const richDoc=await readDocument(pack(new Map([["graph.txt",utf8(rich)],["media/e.txt",media],
  ["layout.json",utf8(JSON.stringify({...layout,edges:{r3:{via:[[18,42]],color:"teal"}}}))]])));
const draft=insertion(richDoc,false);
// Ports belong to their endpoints. A second save in the same editor must not
// turn a reversed route around again or shift its bends a second time.
const routed=await readDocument(pack(new Map([["graph.txt",utf8(source.replace(
  '  说明 = "导师每周和学生一起复盘实验。"','  源端口 = "a"\n  目标端口 = "b"\n  说明 = "导师每周和学生一起复盘实验。"'
).replace('  说明 = "导师从课题经费中支付材料费。"','  源端口 = "source-only"'))],
["layout.json",utf8(JSON.stringify({...layout,edges:{r1:{via:[[12,18],[42,72]]}}}))]])));
const reversed=insertion(routed,false);
for(const e of reversed.edges.slice(0,2))[e.source,e.target]=[e.target,e.source];
for(const card of reversed.nodes)card.x+=20;
for(const format of ["cgraph","cgraphx"] as const){
  const result=await encodeDocument(routed,reversed,true,"zh",format);
  const saved=await readDocument(result.bytes);
  assert.equal(saved.graph.edges.get("r1")!.fields.源端口,"b");
  assert.equal(saved.graph.edges.get("r1")!.fields.目标端口,"a");
  assert.equal(saved.graph.edges.get("r2")!.fields.目标端口,"source-only");
  assert(!("源端口" in saved.graph.edges.get("r2")!.fields));
  assert.deepEqual((saved.layout.edges as Record<string,{via:number[][]}>).r1.via,[[22,72],[-8,18]]);
  routed.graph=result.graph;
  routed.layout=result.editorLayout;
}
const r1=draft.edges.find(e=>e.id==="r1")!;
r1.description='第一行\n[细节] | " → "\n& r3  🧪';
r1.label="导师 指导";
const clone=duplicateCanvasClipboard(selectCanvasClipboard(draft.nodes,draft.edges,["A","B"]),{x:10,y:20});
assert.equal(clone.edges.find(e=>e.label===r1.label)?.description,r1.description);
assert.equal(new Set(clone.edges.map(e=>e.id)).size,7);
const order=(edges:typeof draft.edges)=>edges.slice().sort((a,b)=>a.id.localeCompare(b.id));
let doc=richDoc;
for(const format of ["cgraph","cgraphx","cgraphx","cgraph","cgraphx"] as const){
  for(const syntax of ["en","zh"] as const){
    const saved=await encodeDocument(doc,insertion(doc,false),true,syntax,format);
    const body=raw(saved.bytes);
    assert.equal(body.split("\n")[0],versionLine(format,syntax));
    assert.equal(body.includes("& r1 | A → B"),format==="cgraphx");
    assert.ok(body.includes(syntax==="zh"?"说明 =":"Description ="));
    const opened=await readDocument(saved.bytes);
    assert.notEqual(opened.graph.header.文档,doc.graph.header.文档);
    assert.deepEqual(order(opened.detail.edges),order(draft.edges));
    assert.equal(opened.graph.edges.get("r4")!.fields.说明,"第二次指导");
    assert.deepEqual(opened.graph.edges.get("r4")!.fields.备注,{x:2});
    assert.equal(opened.graph.edges.get("r5")!.fields.源端口,"b");
    assert.equal(opened.graph.groups.size,1);
    assert.equal(opened.graph.nodes.size,3);
    assert.equal(opened.attachments.length,1);
    assert.deepEqual([...opened.attachments[0].body],[...media]);
    const path=(opened.layout.edges as Record<string,{via:number[][];color:string}>).r3;
    assert.equal(path.color,"teal");
    assert.equal(path.via[0][0]-opened.detail.nodes.find(n=>n.id==="A")!.x,18-layout.nodes.A.pos[0]);
    assert.equal(path.via[0][1]-opened.detail.nodes.find(n=>n.id==="A")!.y,42-layout.nodes.A.pos[1]);
    const writeBack=await encodeDocument(opened,insertion(opened,false));
    assert.equal(writeBack.graph.header.文档,opened.graph.header.文档);
    assert.equal(writeBack.graph.format,format);
    doc=opened;
  }
}
for(const syntax of ["en","zh"] as const){
  const blank=emptyDocument(syntax,"cgraphx");
  assert.equal((await readDocument((await encodeDocument(blank,insertion(blank,false))).bytes)).graph.format,"cgraphx");
  const legacy=await readDocument(await readFile(fixture("rain-garden."+(syntax==="zh"?"zh-CN":"en")+".cgraph")));
  const upgraded=await readDocument((await encodeDocument(legacy,insertion(legacy,false),true,syntax,"cgraphx")).bytes);
  assert.deepEqual(order(upgraded.detail.edges),order(legacy.detail.edges));
  assert.deepEqual(upgraded.attachments,legacy.attachments);
}
console.log("PASS CGraphX & CGraph 5: parallel, opposite, undirected and self edges, independent descriptions, clipboard, groups, media, malformed records, 10 conversions");
