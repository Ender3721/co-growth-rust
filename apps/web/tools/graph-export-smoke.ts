import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeCanvasGraph, parseCanvasGraph } from "../src/canvasGraphFormat";
import { fileStem, prepareExport, projectGraph, serializeGraph, targets, type ExternalFormat } from "../src/features/graph-export/exchange";

const from = "private-source", to = "private-target";
const edges = [
  { id: "private-1", source: from, target: to, label: '条件 "a" & <b> 🌿' },
  { id: "private-2", source: from, target: to, label: "+1", directed: false },
  { id: "private-3", source: to, target: from, label: "反馈\n第二行" },
  { id: "private-4", source: to, target: to, label: "自环", directed: true }
];
const title = "测试 | Garden 🌳";
const detail = normalizeCanvasGraph({
  canvas: { id: "private-document", title },
  nodes: [
    { id: from, title: '=1+1, "甲" 🌱', type: "note", x: -250.8, y: 10, width: 205, height: 117,
      content: "body1\nLine & <img onerror=alert(1)>\\N", comment: "private-comment", cardId: "private-card",
      media: [{ id: "private-media", kind: "file", url: "https://private.test/token" }] },
    { id: to, title: "乙 \\N <&>\"", content: "body2\r\n🌳", x: 240, y: 70.25, width: 190, height: 134 },
    { id: "private-isolated", title: "孤立节点", content: "body3", x: 580, y: 40 },
    { id: "private-frame", title: "组合", x: -280, y: -30, width: 740, height: 270, media: [{
      canvasObject: { version: 1, kind: "envelope", points: [[0,0],[740,270]],viewWidth:740,viewHeight:270,
        envelope: { shape: "rectangle", memberIds: [from, to] } }
    }] }
  ], edges
});
const initial = JSON.stringify(detail);
const draft = { title, nodes: detail.nodes, edges: detail.edges };
const graph = projectGraph(draft);
assert.deepEqual(graph.frames[0].members, ["n1","n2"]);
assert.equal(graph.nodes.length, 3);
assert.deepEqual(graph.edges.map(e => e.directed), [true,false,true,true]);
assert.equal(projectGraph(draft,{relationKind:id => id === edges[0].id ? "cause" : undefined}).edges[0].kind,"cause");
const selected = new Set([to,"private-frame"]);
const partial = projectGraph(draft,{selected});
assert.deepEqual(partial.frames[0].members,["n1"]);
assert.deepEqual(partial.edges.map(e => e.label),["自环"]);
assert.equal(partial.edges[0].source, "n1");
assert.equal(partial.edges[0].target, "n1");

const formats: ExternalFormat[] = ["canvas", "graphml", "dot", "drawio", "csv"];
const out = process.env.CG_EXPORT_FIXTURES;
if (out) mkdirSync(out,{recursive:true});
const emit = (name:string, source:string) => { if(out) writeFileSync(join(out,name),source); };
for (const format of formats) {
  const { source, blob } = prepareExport(detail, format);
  assert.equal(blob.size, Buffer.byteLength(source));
  assert.equal(source,serializeGraph(graph,format));
  assert.doesNotMatch(source,/private-|https:\/\//);
  assert.ok(source.includes("孤立节点") && source.includes("自环") && source.includes("body1") && source.includes("🌱"),format);
  const limited = prepareExport(detail, format, { selected, includeContent: false });
  assert.doesNotMatch(limited.source,/private-|孤立节点|条件|body[123]|甲|<img/);
  assert.equal(limited.totals.edges,1);
  assert.equal(limited.totals.nodes,1);
  emit("sample." + targets[format].extension,source);
}
assert.equal(JSON.stringify(detail),initial);
const oversize = prepareExport({...detail,nodes:[{...detail.nodes[0],content:"超".repeat(7_000_000)}],edges:[]}, "graphml");
assert.equal(oversize.exceedsImportLimit,true);
assert.ok(oversize.blob.size>20*1024*1024);
assert.equal(prepareExport(detail, "graphml").exceedsImportLimit,false);
const canvas = JSON.parse(serializeGraph(graph,"canvas"));
assert.equal(canvas.nodes[0].type,"group");
assert.equal(canvas.nodes[1].x,-251);
assert.deepEqual(canvas.edges.map((e:{toEnd:string})=>e.toEnd),["arrow","none","arrow","arrow"]);
assert.deepEqual([canvas.edges[3].fromSide,canvas.edges[3].toSide],["right","top"]);
const graphml = serializeGraph(graph,"graphml");
assert.ok(!graphml.includes("co_growth_") && !graphml.includes("组合") && graphml.includes('directed="false"'));
assert.match(graphml,/attr.name="content"/);
assert.match(graphml,/&amp; &lt;img/);
assert.doesNotMatch(prepareExport(detail,"graphml",{includeContent:false}).source,/attr.name="content"/);
const compat = serializeGraph(graph,"graphml",{uniformDirection:true});
assert.ok(compat.includes("originalDirected") && compat.includes('key="direction">false') && !compat.includes('directed="false"'));
emit("uniform.graphml",compat);
const undirected = {...graph,edges:graph.edges.map(e=>({...e,directed:false}))};
assert.match(serializeGraph(undirected,"graphml"),/edgedefault="undirected"/);
emit("undirected.graphml",serializeGraph(undirected,"graphml"));
const dot = serializeGraph(graph,"dot");
assert.ok(dot.startsWith("digraph G") && dot.includes("dir=none") && dot.includes("\\\\N") && !dot.includes("组合"));
assert.match(serializeGraph(undirected,"dot"),/^graph G .*n1 -- n2/s);
emit("undirected.dot",serializeGraph(undirected,"dot"));
const drawio = serializeGraph(graph,"drawio");
assert.equal((drawio.match(/vertex="1"/g)??[]).length,4);
assert.equal((drawio.match(/edge="1"/g)??[]).length,4);
assert.ok(drawio.includes("html=0;") && !drawio.includes("<img") && drawio.includes('as="points"'));
const note = {...graph.nodes[2], x: 600, width: 200, height: 80, content: "长笔记".repeat(50)};
const open = {...graph, nodes:[note], frames:[], edges:[]};
const needHeight = (test: typeof graph) => Number(serializeGraph(test,"drawio").match(/height="(\d+)"/)?.[1]);
assert.ok(needHeight(open) > 80);
assert.equal(needHeight({...open,nodes:[note,{...note,id:"sibling",x:650,y:135}]}),80);
assert.equal(note.height,80);
const csv = serializeGraph(graph,"csv");
assert.ok(csv.startsWith('\ufeff"record"') && csv.endsWith("\r\n") && csv.includes('"\t=1+1, ""甲"" 🌱"'));
assert.ok(csv.includes('"\t+1"') && csv.includes(',-250.8,') && csv.includes('"n1 n2"'));
for (const risk of [" @test", "\r=1", "-2", "＋3", "＝1", "\t＠name", "－10"]) {
  const n = {...graph.nodes[0], title:risk};
  assert.ok(serializeGraph({...graph,nodes:[n]}, "csv").includes('"\t' + risk + '"'));
}
for (const table of ["nodes","edges"] as const) {
  const split = prepareExport(detail, "csv", {table});
  assert.equal(split.totals.groups,0);
  assert.doesNotMatch(split.source,table==="nodes"?/自环|组合/:/body1|组合|孤立节点/);
  emit(table + ".csv",split.source);
}
const connectedFrame = {...graph,edges:[{...graph.edges[0], source:graph.frames[0].id}]};
assert.ok(serializeGraph(connectedFrame,"graphml").includes('node id="g1"'));
const invalidXml = {...graph,title:"\u0000\u0001\ud800\udfff\ud800🌿"};
assert.ok(serializeGraph(invalidXml,"graphml").includes("��\ud800\udfff�🌿"));
assert.deepEqual(parseCanvasGraph(prepareExport(detail,"json").source),detail);
assert.throws(()=>prepareExport(detail,"json",{selected}));
assert.throws(()=>prepareExport(detail,"json",{includeContent:false}));
assert.throws(()=>projectGraph({...draft,nodes:[...draft.nodes,draft.nodes[0]]}));
assert.throws(()=>projectGraph({...draft,edges:[...edges,edges[0]]}));
assert.throws(()=>projectGraph({...draft,edges:[{...edges[0],source:"missing"}]}));
assert.equal(fileStem("NUL"),"_NUL");
assert.equal(fileStem(" ... "),"canvas");
assert.equal(fileStem('a<>:"/\\|?*'),"a_________");
assert.equal(Array.from(fileStem("🌱".repeat(120))).length,80);
assert.deepEqual(JSON.parse(serializeGraph(projectGraph({title:"",nodes:[],edges:[]}),"canvas")),{nodes:[],edges:[]});
console.log("Graph export passed for 5 external formats, selections, text filters, fallback JSON, escaping and malformed graphs.");
