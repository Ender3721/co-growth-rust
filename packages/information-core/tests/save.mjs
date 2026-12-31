import assert from "node:assert/strict";
import {planGraphSave, projectCanvas} from "../dist/index.js";

const node=(id,i)=>({id,added:i,get content(){throw Error("content crossed topology boundary")}});
const link=(source,target,role)=>({id:source+target,source,target,role});
const nodes=[..."abcdefg"].map(node);
const first={id:"A",created:1,anchor:"b",nodes:["a","b","c"]};
const second={id:"B",created:2,anchor:"d",nodes:["d","e"]};
const previous=[second,first];
const ab=link("a","b"),bc=link("b","c"),de=link("d","e");
const save=(edges,extra={})=>planGraphSave({previous,nodes,edges,...extra});
const base=save([ab,bc,de,link("c","d")]);
assert.deepEqual(base.graphs.map(g=>g.retained),["A","B"]);
assert.deepEqual(base.relations,["cd"]);
assert.deepEqual(base.standalone,["f","g"]);
assert.equal(base.graphs[0].anchor,"b");
const split=save([de]);
assert.deepEqual(split.graphs.map(g=>[g.retained,g.anchor,g.branch]),[
  [null,"a",1],[null,"b",2],[null,"c",3],["B","d",null]]);
const missing=save([],{nodes:[node("c",1),node("a",1)]});
assert.equal(missing.graphs[0].anchor,"a");
assert.deepEqual(missing.emptied,["B"]);
const merged=save([ab,link("b","d","structure"),de],{targets:["B"]});
assert.equal(merged.graphs[0].retained,null);
assert.equal(merged.graphs[0].anchor,"d");
assert.deepEqual(merged.graphs[0].merged,["A","B"]);
assert.deepEqual(merged.graphs[0].sources,["A","B"]);
assert.equal(merged.graphs[1].retained,null);
assert.deepEqual(merged.graphs[1].sources,["A"]);
assert.equal(merged.graphs[1].branch,1);
const combined=save([ab,bc,de,link("a","e","structure")]).graphs[0];
assert.equal(combined.retained,null);
assert.deepEqual(combined.merged,["A","B"]);
// The merge target can be a fragment that no longer contains its original anchor.
const mixed=save([ab,de,link("c","d","structure")],{targets:["A"]});
assert.deepEqual(mixed.graphs.map(g=>[g.retained,g.anchor,g.sources]),[
  [null,"b",["A"]],[null,"c",["A","B"]]]);
// Removing the anchor without partitioning the remaining nodes preserves identity.
const cropped=save([link("a","c"),de],{nodes:nodes.filter(n=>n.id!=="b")});
assert.equal(cropped.graphs[0].retained,"A");
assert.equal(cropped.graphs[0].anchor,"a");
assert.throws(()=>save([ab,bc,de],{targets:["B"]}),/invalid_merge_target/);
assert.throws(()=>save([ab,bc,de,link("a","e","structure")],{targets:["A","B"]}),/invalid_merge_target/);
assert.deepEqual(save([ab,bc,de,link("a","f"),link("f","g"),link("g","d")]).graphs.map(g=>g.retained),["A","B"]);
assert.deepEqual(save([ab,bc,de,link("b","a","relation")]).relations,["ba"]);
assert.deepEqual(save([ab,bc,de,link("a","e","structure")],{nodes:[...nodes].reverse()}),
  save([link("a","e","structure"),de,bc,ab]));
assert.throws(()=>save([ab,ab]),/duplicate_edge/);
assert.throws(()=>save([link("a","z")]),/missing_endpoint/);
assert.throws(()=>save([],{previous:[first,first]}),/invalid_history/);
let serial=0;
const allocate=()=>"id-"+ ++serial;
const vertices=nodes.map((n,i)=>({id:n.id,added:i,x:100*i,y:60,title:"标题 "+n.id}));
const edges=[ab,bc,de].map(e=>({...e,label:"意义",directed:true}));
const draft={nodes:vertices,edges};
const blank={positions:[],graphs:[],edges:[]};
const next=projectCanvas(blank,draft,1,allocate);
const prior={positions:[...next.positions.values()],graphs:[...next.graphs.values()],edges};
const unchanged=projectCanvas(prior,{nodes:vertices.map(v=>({...v,x:v.x+1000,title:"换标题"})),edges},2,()=>{throw Error("should not allocate")});
assert.deepEqual(unchanged.snapshots,next.snapshots);
assert.equal(unchanged.changes.size,0);
for (const description of ["上游 → 下游\n副标题", ""]) {
  const annotated=edges.map(e=>e.id==="bc"?{...e,description}:e);
  const described=projectCanvas(prior,{nodes:vertices,edges:annotated},2,()=>{throw Error("description must not change graph identity")});
  const snapshot=described.snapshots.get(next.positions.get("b").graph);
  assert.equal(snapshot.edges.find(e=>e.id==="bc").description,description);
  assert.equal("description" in snapshot.edges.find(e=>e.id==="ab"),false);
}
const one=projectCanvas(prior,{nodes:vertices,edges:edges.slice(1)},3,allocate);
const branch=one.positions.get("b");
assert.equal(one.graphs.get(branch.graph).title,"标题 a · 分支 2");
assert.equal(one.positions.get("b").card,next.positions.get("b").card);
assert.notEqual(one.positions.get("a").graph,next.positions.get("a").graph);
assert.notEqual(branch.graph,next.positions.get("a").graph);
assert.notEqual(one.positions.get("a").graph,branch.graph);
assert.equal(one.positions.get("d").graph,next.positions.get("d").graph);
assert.equal(one.snapshots.get(branch.graph).edges[0].label,"意义");
assert.deepEqual(one.snapshots.get(branch.graph).edges[0],{id:"bc",source:"b",target:"c",directed:true,label:"意义"});
assert.equal(one.changes.size,2);
console.log("PASS anchors, split/merge, retained singletons, identities, projection and cross-graph relations");
