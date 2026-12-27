import assert from "node:assert/strict";
import {review,branchPositions,type Row} from "../src/local/review";
import {turns} from "../src/local/turns";
import {star} from "../src/local/star";
import {chain} from "../src/local/chain";
import {segment} from "../src/local/segment";

assert.deepEqual(turns("背景\n林老师：花期？\n10:30 现场见\nhttps://example.org/q\nJane Doe:\nYes!\nC:\\notes.txt"),[
  {title:"对话背景",content:"背景"},
  {title:"林老师",content:"花期？\n10:30 现场见\nhttps://example.org/q"},
  {title:"Jane Doe",content:"Yes!\nC:\\notes.txt"}
]);
assert.equal(segment("文".repeat(44)+"🌱")[0].title,"文".repeat(44));
assert.deepEqual(turns("A: 一\r\nB: 二\r\nA: 三").map(p=>p.title),["A","B","A"]);
assert.deepEqual(turns("A:\nB: 二\nC:"),[{title:"对话背景",content:"A:"},{title:"B",content:"二\nC:"}]);

const rows:Row[]="ABCDE".split("").map(title=>({title,content:title,included:true}));
rows[3].parent=1;
rows[4].parent=1;
const {proposal,incoming}=review(rows,star);
assert.deepEqual(incoming,[[],[1],[1],[2],[2]]);
assert.deepEqual(proposal.items,rows.map(({content,title})=>({content,title})));
assert.deepEqual(branchPositions(5,proposal.links),[
  {col:0,row:1.25},{col:1,row:.5},{col:1,row:2},{col:2,row:0},{col:2,row:1}
]);
rows[1].included=false;
const relink=review(rows,star);
assert.deepEqual(relink.proposal.items.map(n=>n.title),["A","C","D","E"]);
assert.deepEqual(relink.incoming,[[],[],[1],[1],[1]]);
assert.deepEqual([...relink.detached],[3,4]);
rows[1].included=true;
assert.deepEqual(review(rows,star).proposal,proposal);
assert.equal(branchPositions(5,chain(rows)),undefined);
assert.equal(branchPositions(5,star(rows)),undefined);
assert.equal(review(rows.map(r=>({...r,included:false})),star).ready,false);
assert.equal(review([{...rows[0],content:"  "}],chain).ready,false);
assert.equal(review([{...rows[0],content:"  ",included:false},rows[1]],chain).ready,true);

// Exhaustively check exclusions. Every kept card has exactly one earlier
// parent apart from the root, even when its chosen parent is unchecked.
for(const organize of [chain,star])for(let bits=1;bits<32;bits++){
  const selection=rows.map((r,i)=>({...r,included:!!(bits&(1<<i))}));
  const {proposal:p,sources}=review(selection,organize);
  const n=sources.length;
  assert.equal(p.links.length,n-1);
  assert.equal(new Set(p.links.map(l=>l.to)).size,n-1);
  assert(p.links.every(l=>l.from>=0&&l.from<l.to&&l.to<n));
}
const large=Array.from({length:200},(_,n)=>({...rows[0],parent:n?Math.floor((n-1)/2):undefined}));
const tree=review(large,chain).proposal;
const points=branchPositions(200,tree.links)!;
assert.equal(points.length,200);
for(let i=0;i<points.length;i++)for(let j=0;j<i;j++){
  const a=points[i],b=points[j];
  assert(a.col!==b.col||Math.abs(a.row-b.row)>=1);
}
console.log("PASS paragraph and turn parsing, 62 selections, valid remapping, empty drafts and 200-card branch layout");
