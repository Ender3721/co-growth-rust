import assert from "node:assert/strict";
import {applyCardEnvelope,projectCardEnvelopes,snapshotCardEnvelopes} from "../src/canvasCardEnvelope";
import {deleteCanvasNodes} from "../src/canvasDeletion";
import {objectOf,envelopeBinding,remapEnvelopeMembers} from "../src/canvasObjects";
import {resizeObjectGroup} from "../src/canvasObjectTransforms";
import {objectBounds,resizeObjectGroup as surfaceResize,resizeFromCorner} from "../src/features/canvas-surface/geometry";
import type {CanvasNode} from "../src/types";

assert.equal(resizeObjectGroup,surfaceResize,"shapes and modules must share one resize primitive");
const cards=[{x:80,y:70},{x:460,y:300},{x:380,y:90}].map((p,i)=>({
  ...p,id:"card-"+i,type:"note",title:"卡片 "+i,content:"内容",width:220,height:100
} as CanvasNode));
const members=cards.map(n=>({id:n.id,bounds:{x:n.x,y:n.y,width:n.width!,height:n.height!}}));
const first=applyCardEnvelope({nodes:cards,edges:[]},"rectangle",members);
assert.equal(first.nodes.length,4);
const next=applyCardEnvelope(first,"contour",[...members].reverse());
assert.equal(next.envelopeId,first.envelopeId);
assert.equal(next.nodes.length,4);
const outline=next.nodes[3];
const binding=(n:CanvasNode)=>envelopeBinding(objectOf(n))!;
assert.equal(binding(outline).shape,"contour");
const nodes=next.nodes.map((node,i)=>({id:node.id,data:{node},position:{x:node.x+(i===1?88:0),y:node.y},
  measured:{width:node.width!,height:node.height!}}));
const display=projectCardEnvelopes(nodes);
assert.equal(display[3].data.node.width,outline.width!+88);
const saved=snapshotCardEnvelopes(next.nodes,id=>display.find(n=>n.id===id));
assert.equal(saved[3].width,display[3].data.node.width);
const copy=remapEnvelopeMembers(outline,new Map([["card-1","new-a"],["card-2","new-b"]]));
assert.deepEqual(binding(copy).memberIds.sort(),["new-a","new-b"]);
const removed=deleteCanvasNodes(saved,[],["card-0","card-1"]);
assert.deepEqual(binding(removed.nodes[1]).memberIds,["card-2"]);
assert.equal(deleteCanvasNodes(removed.nodes,[],["card-2"]).nodes.length,0);
const before=objectBounds(cards);
for(const corner of ["nw","ne","sw","se"] as const){
 const dx=corner.includes("w")?-100:100,dy=corner.includes("n")?-50:50;
 const result=objectBounds(resizeFromCorner(cards,corner,dx,dy));
 assert(Math.abs(result.width-before.width-100)<.01&&Math.abs(result.height-before.height-50)<.01);
 assert(Math.abs(result.x-before.x-Math.min(0,dx))<1e-8);
 assert(Math.abs(result.y-before.y-Math.min(0,dy))<1e-8);
}
console.log("PASS shared group geometry, bound card outline, projection, snapshot, copy and deletion");
