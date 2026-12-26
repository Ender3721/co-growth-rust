import assert from "node:assert/strict";
import {
  emptySheet,updatePlacements,propagatePlacements,graphSnapshot,mountGraph,projectOrganization
} from "../dist/index.js";

const pin=x=>({x,y:50,card:"card-"+x,added:x+10,attributes:{},group:null});
const edge=(id,a,b)=>({id,source:a,target:b,directed:true,label:"关联"});
const abc=emptySheet();
abc.pins={a:pin(0),b:pin(200),c:pin(400)};
const edges=[edge("ab","a","b"),edge("bc","b","c")];
const [saved,initial]=updatePlacements("init",{now:1,history:{},titles:{"card-0":"根"},
  before:emptySheet(),next:abc,edges});
const graph=initial.revisions[0];
assert.equal(graph.title,"根");
const [other,anchor]=mountGraph("place",emptySheet(),graph.id,graphSnapshot(graph.graph),"remote",700,100);
const find=(sheet,member)=>Object.entries(sheet.pins).find(([,p])=>p.group?.member===member);
const id=find(other,"c")[0];
other.pins[id].card="my-variant";
other.pins[id].attributes.width=521;
other.pins.note=pin(2000);
other.edges.outer={...edge("outer","note",id),member:null};
const next=structuredClone(saved);
next.edges={};
for(const pin of Object.values(next.pins))pin.x+=350;
const history={[graph.id]:graph};
const [edited,changes]=updatePlacements("split",{now:2,history,titles:{},before:saved,next,edges:edges.slice(0,1)});
const projected=propagatePlacements("changed",saved,edited,other,changes);
assert.equal(projected.pins[anchor].x,700);
assert.equal(projected.pins[anchor].group.graph,graph.id);
assert.equal(projected.pins[id].x,1100);
assert.equal(projected.pins[id].attributes.width,521);
assert.equal(projected.pins[id].card,"my-variant");
assert.equal(projected.pins[id].group.graph,edited.pins.c.group.graph);
assert.equal(projected.edges.outer.target,id);
assert.equal(Object.keys(projected.edges).length,2);
assert.equal(changes.revisions.find(x=>x.id!==graph.id).graph.nodes.c.card,"card-400");
assert.deepEqual(projectOrganization(saved,edited,saved).pins,edited.pins);
const unchanged=structuredClone(saved);
unchanged.edges={};
const [,same]=updatePlacements("same",{now:3,history,titles:{},before:saved,next:unchanged,edges});
assert.deepEqual(same.revisions,[]);
assert.throws(()=>updatePlacements("bad",{now:3,history,titles:{},before:saved,next:unchanged,
  edges:[{...edges[0],role:"structure",mergeTarget:"foreign"}]}),/placement_invalid/);
console.log("PASS shared placement rules, variant, translation, external endpoint, no-op save and invalid merge");
