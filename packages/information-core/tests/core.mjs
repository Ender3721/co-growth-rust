import assert from "node:assert/strict";
import "./save.mjs";
import "./placement.mjs";
import { partitionGraph, canvasTopology, repairConversation, parentOptions, branchIds, planEdit,
  projectObjects, checkRevision, cardBinding, parseObjectReference } from "../dist/index.js";

const cells = (...ids)=>ids.map(id=>({id,get content(){throw Error("body leaked into topology");}}));
const link = (source,target,id=source+"->"+target)=>({id,source,target});
const normalized = groups=>groups.map(ids=>ids.slice().sort()).sort((a,b)=>a[0].localeCompare(b[0]));

// Independent disjoint-set oracle, seeded for reproducible failures.
let seed=0x47a310;
function random(n) {
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed%n;
}
for (let trial=0;trial<400;trial++) {
  const n = random(45)+1;
  const ids = Array.from({length:n},(_,i)=>"卡:"+trial+"|"+i);
  const nodes = cells(...ids);
  const parents = ids.map((_,i)=>i);
  function find(i) {while(parents[i]!==i) i=parents[i]; return i;}
  const edges = [], pairs=new Set();
  const m = random(n*3);
  for(let k=0;k<m;k++){
    const i = random(n), j = random(n), key = Math.min(i,j)+":"+Math.max(i,j);
    if (i===j || pairs.has(key)) continue;
    pairs.add(key);
    parents[find(i)]=find(j);
    edges.push({...link(ids[i],ids[j],"edge-"+k),directed:!!random(2)});
  }
  const expected = new Map();
  ids.forEach((id,i)=>{
    const group = find(i);
    if(!expected.has(group)) expected.set(group,[]);
    expected.get(group).push(id);
  });
  const result = partitionGraph(nodes,edges);
  assert.equal(result.connected,expected.size===1);
  assert.equal(result.valid,true);
  assert.deepEqual(normalized(result.components),normalized([...expected.values()]));
  assert.deepEqual(partitionGraph(nodes,edges),result);
  const {retained,bridges}=repairConversation(nodes,edges);
  const repaired=partitionGraph(nodes,[...retained.map(i=>edges[i]),...bridges]);
  assert.equal(repaired.invalid,null);
  assert.equal(bridges.length,expected.size-1);
}
const abc=cells("a","b","c"), ab=link("a","b"), bc=link("b","c");
assert.equal(partitionGraph([],[]).invalid,"empty");
assert.equal(partitionGraph(abc,[]).invalid,"disconnected");
assert.equal(partitionGraph(cells("a","a"),[]).invalid,"duplicate_node");
for(const [edges,reason] of [
  [[link("a","a")],"self_edge"],[[link("a","z")],"edge_endpoint_missing"],
  [[ab,link("b","a")],"duplicate_edge"],[[ab,{...bc,id:ab.id}],"duplicate_edge"]
]) assert.equal(partitionGraph(abc,edges).invalid,reason);
const canvas=canvasTopology([...abc,...cells("ink")],[ab,link("c","ink")],["ink"],[link("b","ink"),link("ink","b")]);
assert.deepEqual(canvas.attachments,[0]);
assert.deepEqual(canvas.content.components,[["a","b"],["c"]]);
assert.deepEqual(canvas.cardEdges,[0]);
assert.deepEqual(canvas.visualEdges,[1]);
assert.equal(canvas.visual.connected,true);
assert.deepEqual(branchIds(abc,[ab,bc],"b"),["b","c"]);
assert.equal(parentOptions(abc,[ab,bc],"b").automaticDetach,"a");
assert.equal(parentOptions(abc,[{...ab,label:"because"},bc],"b").automaticDetach,undefined);
assert.equal(planEdit(abc,[ab,bc],{type:"reparent",node:"a",parent:"c"}).reason,"descendant");
assert.equal(planEdit(abc,[ab],{type:"connect",source:"b",target:"a"}).reason,"duplicate");
assert.equal(planEdit(abc,[ab],{type:"disconnect",edge:"missing"}).reason,"missing_edge");
assert.equal(planEdit(cells("a"),[],{type:"removeNode",node:"a"}).reason,"last_node");
assert.equal(planEdit(cells(...Array.from({length:100},(_,i)=>String(i))),[],
  {type:"addChild",parent:"0",child:"100"}).reason,"node_limit");
assert.equal(planEdit(abc,Array(200).fill(ab),{type:"connect",source:"a",target:"c"}).reason,"edge_limit");
const ids=Array.from({length:10000},(_,i)=>String(i));
const chain=ids.slice(1).map((id,i)=>link(ids[i],id));
assert.equal(partitionGraph(cells(...ids),chain).components[0].length,ids.length);
assert.equal(branchIds(cells(...ids),chain,"0").length,ids.length);
assert.equal(partitionGraph(cells("clean"),[]).connected,true);
assert.equal(cardBinding("source","canvas","private"),"private");
assert.equal(cardBinding("source","canvas","private",true),"source");
assert.equal(cardBinding(undefined,undefined,"private",true),undefined);

const base="https://workspace.test/";
const owner={kind:"canvas",id:"whole",teamId:"one"};
const targets=["graph","card","canvas"].map(kind=>({kind,id:"abc",teamId:"two"}));
for (const target of targets) {
  assert.deepEqual(parseObjectReference("?team_id=two#"+target.kind+"/abc",base),target);
}
for(const url of ["#unknown/1","https://elsewhere.test/#graph/abc","//elsewhere.test/#card/abc",
  "javascript:alert(1)#canvas/a","#graph/../a","#graph/","#graph/%62","#graph/"+("a".repeat(65))])
  assert.equal(parseObjectReference(url,base),null);
const projection=projectObjects({owner,
  placements:[{node:"a",source:"shared",personal:"private"},{node:"b",source:"shared"},{node:"c"}],
  groups:[["a","b"]],references:[
    ...targets.map(target=>({node:"c",target})),{node:"c",target:targets[0]},
    {node:"missing",target:targets[1]},{node:null,target:targets[2]}
  ]});
assert.deepEqual(projection.owner,owner);
assert.equal(projection.uniqueSources,1);
assert.equal(projection.collected,2);
assert.deepEqual(projection.relations.filter(r=>r.kind==="contains").map(r=>r.component),[0,0,null]);
assert.deepEqual(projection.relations.filter(r=>r.kind==="reference").map(r=>r.index),[0,1,2,5]);
const version={object:owner,workspace:"one",version:2,currentVersion:2,editable:true};
assert.equal(checkRevision(version),null);
assert.equal(checkRevision({...version,workspace:"two"}),"wrong_space");
assert.equal(checkRevision({...version,editable:false}),"read_only");
for (const versionValue of [1,3,-1,1.5,NaN]) assert.equal(checkRevision({...version,version:versionValue}),"version_conflict");
console.log("PASS 400 reproducible partitions, 10,000-node traversal, separation of visual links, revisions, bindings and references");
