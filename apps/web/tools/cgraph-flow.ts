import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {flowPlanSchema,flowReplySchema} from "@co-growth/contracts/graph";
import {flowExample,signalExample} from "../src/local/cgraph/flowExample";
import {flowKey,flowInput,readPlan,scope} from "../src/local/cgraph/flow";
import {readDocument,encodeDocument,insertion} from "../src/local/cgraph/document";
import {text,unpack} from "../src/local/cgraph/archive";
import {setUiLanguage} from "../src/i18n";
import {timeline,frameAt,deliveries} from "../src/local/cgraph/timeline";
import {flowView} from "../src/local/cgraph/flowStructures";
import {roster,weeklyReview} from "../src/local/cgraph/practicalExamples";

const raw=(data:Uint8Array)=>text(unpack(data).get("graph.txt")!);
const normalized=(data:Uint8Array)=>raw(data).replace(/^(?:文档|Document|Created|Modified|创建时间|修改时间) = .+$/gm,"");
for(const syntax of ["zh","en"] as const){
  setUiLanguage(syntax==="zh"?"zh-CN":"en");
  for(const [name,create] of [["weekly-review",weeklyReview],["roster",roster]] as const){
    const generated=await create(syntax);
    const path=new URL("../../../examples/"+name+"."+(syntax==="zh"?"zh-CN":"en")+".cgraphx",import.meta.url);
    if(process.argv.includes("--examples")||process.argv.includes("--structure-examples"))await writeFile(path,generated);
    const shipped=await readFile(path);
    assert.equal(normalized(generated),normalized(shipped));
    const doc=await readDocument(shipped);
    const draft=scope(insertion(doc,false));
    const plan=readPlan(doc.graph)!;
    const view=flowView(draft,plan);
    assert.equal(view.groups.length,name==="roster"?1:2);
    assert(draft.edges.every(e=>e.description?.trim()));
    if(name==="roster"){
      assert.deepEqual(view.groups[0].plan,plan);
      assert.equal(plan.nodes.filter(n=>n.op==="collect").length,2);
      continue;
    }
    assert.deepEqual(view.groups.map(g=>g.root),["notes","tags"]);
    const tasks=flowInput(draft,view.groups[0].plan);
    assert.deepEqual(tasks.nodes.map(n=>n.id),["notes","keyword","distinct","actions"]);
    assert.deepEqual(tasks.edges.map(e=>e.id),["entries","matches","tasks"]);
    assert.deepEqual(flowInput(draft,view.groups[1].plan).edges.map(e=>e.port),["names","counts","feedback","data"]);
    assert.equal(view.ports.has("context"),false);
    assert.equal(view.edges.has("context"),true);
    // Identical names, edited labels and other inputs do not change identity.
    draft.nodes.find(n=>n.id==="priorities")!.title=draft.nodes.find(n=>n.id==="actions")!.title;
    draft.nodes.find(n=>n.id==="tags")!.content="private ".repeat(10000);
    assert.deepEqual(flowInput(draft,flowView(draft,plan).roots.get("notes")!.plan),tasks);
    assert.throws(()=>flowInput(draft,view.groups[1].plan));
    assert.equal(flowView(draft,{...plan,edges:[...plan.edges,{id:"context",port:"data"}]}).groups.length,1);
    assert.equal(flowView(draft,{...plan,edges:plan.edges.filter(e=>e.id!=="entries")}).groups.length,3);
    const incomplete=flowView(draft,{...plan,nodes:plan.nodes.filter(n=>n.id!=="keyword")});
    assert.equal(incomplete.groups[0].plan.edges.length,3);
    assert.equal(incomplete.groups[1].root,"tags");
    assert.equal(flowView(draft,undefined).groups.length,0);
  }
  const bytes=await flowExample(syntax);
  const signals=await signalExample(syntax);
  const signalPath=new URL("../../../examples/signal-flow."+(syntax==="zh"?"zh-CN":"en")+".cgraphx",import.meta.url);
  if(process.argv.includes("--examples"))await writeFile(signalPath,signals);
  assert.equal(normalized(signals),normalized(await readFile(signalPath)));
  const model=await readDocument(signals);
  const request=flowInput(insertion(model,false),readPlan(model.graph)!);
  assert.deepEqual(request.nodes.map(n=>n.op),["inbox","when","when","when","collect"]);
  assert.equal(request.nodes[3].signal,model.detail.nodes[3].title);
  assert.equal(request.nodes[3].text,request.nodes[1].signal+"\n"+request.nodes[2].signal);
  const name="topic-flow."+(syntax==="zh"?"zh-CN":"en")+".cgraphx";
  const path=new URL("../../../examples/"+name,import.meta.url);
  if(process.argv.includes("--examples"))await writeFile(path,bytes);
  const shipped=await readFile(path);
  assert.equal(normalized(bytes),normalized(shipped));
  const doc=await readDocument(shipped,name);
  const draft=scope(insertion(doc,false));
  const plan=readPlan(doc.graph)!;
  assert.equal(plan.version,1);
  const input=flowInput(draft,plan);
  assert.equal(input.nodes[0].text,draft.nodes[0].content);
  assert(!("text" in input.nodes[1]));
  assert.deepEqual(input.edges.map(e=>[e.port,e.source,e.target]),[
    ["names","A","B"],["counts","A","B"],["feedback","B","A"],["data","B","C"],
  ]);
  const rich="\\[完成\\] **插图**\n[核对](https://example.com/hidden)\n\n下一行<br>![说明](attachment:unused)";
  draft.nodes[0].content=rich;
  assert.equal(flowInput(draft,plan).nodes[0].text,"[完成] 插图\n核对\n下一行\n说明");
  assert.equal(draft.nodes[0].content,rich);
  draft.nodes[0].content="X Y Z X X";
  draft.nodes[2].content="not an input";
  draft.edges.push({id:"knowledge",source:"C",target:"A",directed:true,label:"knowledge",description:"private note"});
  assert(!JSON.stringify(flowInput(draft,plan)).includes("private note"));
  assert.equal(flowInput(draft,plan).nodes[0].text,"X Y Z X X");
  const legacy=await encodeDocument(doc,draft,true,"zh","cgraph");
  const dormant=await readDocument(legacy.bytes,"copy.cgraph");
  assert.deepEqual(readPlan(dormant.graph),plan);
  const x=await encodeDocument(dormant,insertion(dormant,false),true,"en","cgraphx");
  const reopened=await readDocument(x.bytes,"copy.cgraphx");
  assert.deepEqual(flowInput(insertion(reopened,false),readPlan(reopened.graph)!),flowInput(draft,plan));
  assert.equal(reopened.graph.edges.get("knowledge")?.fields.说明,"private note");
  const changed={...draft,nodes:draft.nodes.slice(0,2),edges:draft.edges.slice(0,3)};
  const reduced=await encodeDocument(doc,changed);
  assert.equal(readPlan(reduced.graph)?.nodes.length,2);
  assert.equal(readPlan(reduced.graph)?.edges.length,3);
  assert.equal(plan.nodes.length,3);
  assert(!flowPlanSchema.safeParse({...plan,nodes:[...plan.nodes,plan.nodes[0]]}).success);
  assert(!flowPlanSchema.safeParse({...plan,edges:[...plan.edges,plan.edges[1]]}).success);
  assert(!flowPlanSchema.safeParse({...plan,nodes:[{id:"A",op:"shell"}]}).success);
  assert(!flowPlanSchema.safeParse({...plan,code:"untrusted"}).success);
  assert(!flowReplySchema.safeParse({stop:"ok",outputs:[],rounds:[]}).success);
  const future={...plan,version:2,extensions:["future"]};
  doc.graph.header[flowKey]=future;
  assert.equal(readPlan(doc.graph),undefined);
  const protectedCopy=await encodeDocument(doc,draft,true);
  assert.deepEqual(protectedCopy.graph.header[flowKey],future);
  assert.equal(readPlan((await readDocument(protectedCopy.bytes)).graph),undefined);
}
// Arbitrary identities, forked output and delayed feedback. The empty edge
// remains a relationship on the graph but has no packet in this round.
const ids=["one","two","three","four","five","six"];
const events=timeline({
  request:{version:1,nodes:[{id:"start",op:"inbox"},{id:"gate",op:"when"},{id:"done",op:"collect"}],edges:[
    {id:"a",source:"start",target:"gate",port:"data",directed:true},
    {id:"b",source:"gate",target:"start",port:"feedback",directed:true},
    {id:"c",source:"start",target:"done",port:"data",directed:true}
  ]},
  result:{rounds:[
    {nodes:[{id:"start",values:ids},{id:"gate",values:["go"]},{id:"done",values:ids}],edges:[
      {id:"a",values:ids},{id:"b",values:["go"]},{id:"c",values:ids}
    ]},
    {nodes:[{id:"start",values:["go"]},{id:"gate",values:[],waiting:["hold"]},{id:"done",values:["go"]}],edges:[
      {id:"a",values:["go"]},{id:"b",values:[]},{id:"c",values:["go"]}
    ]}
  ],outputs:[{id:"done",values:[...ids,"go"]}],stop:"complete"}
});
assert.equal(events.steps.length,10);
assert.deepEqual(deliveries(events,"a",0,false),[]);
assert.deepEqual(deliveries(events,"a",1,false),[{round:1,values:["one"]}]);
assert.deepEqual(deliveries(events,"a",3,true),[{round:1,values:ids}]);
assert.deepEqual(deliveries(events,"b",6,false),[]);
assert.deepEqual(deliveries(events,"b",6,true),[{round:1,values:["go"]}]);
assert.deepEqual(deliveries(events,"a",9,true),[{round:2,values:["go"]},{round:1,values:ids}]);
assert.equal(events.steps[0].packets.size,2);
assert.equal(frameAt(events,0,false).cards.get("gate")?.incoming,undefined);
assert.equal(frameAt(events,0,true).cards.get("gate")?.incoming?.[0].text,"one");
assert.equal(frameAt(events,1,false).cards.get("gate")?.incoming?.[0].text,"one");
assert.equal(frameAt(events,1,true).cards.get("gate")?.incoming?.[0].text,"two");
assert.equal(frameAt(events,6,false).cards.get("start")?.incoming,undefined);
assert.equal(frameAt(events,6,true).cards.get("start")?.incoming?.[0].text,"go");
assert.deepEqual(events.steps[3].packets.get("a"),{text:"four",remaining:2});
assert.equal(frameAt(events,1).cards.get("done")?.values,undefined);
assert.equal(events.steps[6].packets.get("b")?.text,"go");
assert.deepEqual(frameAt(events,6).cards.get("done")?.values,ids);
assert.deepEqual(frameAt(events,9).cards.get("done")?.values,[...ids,"go"]);
assert.deepEqual(frameAt(events,9).cards.get("gate")?.waiting,["hold"]);
assert.deepEqual(frameAt(events,0).cards.get("start")?.values,ids);
console.log("PASS live graph examples, scoped input, dormant CGraph round-trip, deletion, validation, future plans and timeline boundaries");
