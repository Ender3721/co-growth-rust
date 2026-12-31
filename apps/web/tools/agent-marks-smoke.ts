import assert from "node:assert/strict";
import {conversation,localSpeaker,connectionSpeaker} from "../src/conversationMarks";
import type {CanvasNode,CanvasEdge} from "../src/types";

const note=(id:string,title:string):CanvasNode=>({id,title,type:"note",x:0,y:0,content:""});
const nodes=[note("1","集成 → 客户端与插件 · 提问"),note("2","插件 → 集成 · 进展"),
  note("3","客户端 → 集成 · 决定"),note("4","客户端 → 集成 · 回复"),note("5","插件 · 联调 → 客户端 · 回复")];
const edge=(source:string,target:string):CanvasEdge=>({id:source+target,source,target,directed:true,label:"回复"});
const edges=[edge("1","2"),edge("2","4"),edge("1","5")];
const snapshot=JSON.stringify({nodes,edges});
const a=conversation(nodes,edges);
assert.equal(a.lines.size,5);
assert.deepEqual(a.people.get("local:集成")?.received,["2","3","4"]);
assert.deepEqual(a.people.get("local:插件")?.received,["1"]);
assert.equal(a.lines.get("4")?.parent,"2");
assert.equal(a.lines.get("4")?.to[0].name,"集成");
assert.equal(a.lines.get("5")?.from?.name,"插件 · 联调");
assert.equal(conversation(nodes,[]).lines.size,0);
assert.equal(conversation(nodes,[{...edge("1","2"),directed:false}]).lines.size,0);
assert.equal(conversation(nodes,[{...edge("1","2"),label:"引用"}]).lines.size,0);
assert.equal(conversation([...nodes,note("6","个人便签")],edges).lines.has("3"),false);
assert.equal(conversation([note("6","项目 → 预算 · 回复")],[]).lines.size,0);
assert.equal(conversation([note("6","已改标题")],[],[{node:"6",sender:"我",to:"插件"}]).lines.get("6")?.from?.self,true);
const mixed=[note("1","我 → 财务 · 提问"),note("2","财务 → 我 · 回复")];
assert.equal(conversation([...mixed,note("3","周报")],[edge("1","2")]).lines.size,0);
const saved=conversation(mixed,[edge("1","2")]);
assert.equal(saved.lines.get("1")?.from?.self,false);
assert.equal(saved.lines.get("1")?.inferred,true);
assert.equal(saved.people.has("owner"),false);
const aliases=conversation(nodes.slice(0,3),[],[
  {node:"1",sender:"我"},{node:"2",sender:"Me"},{node:"3",sender:"甲",to:"我、Me"}]);
assert.deepEqual(aliases.people.get("owner")?.received,["3"]);
assert.equal(aliases.lines.get("3")?.to.length,1);
assert.equal(localSpeaker("Me").key,localSpeaker("我").key);
assert.equal(localSpeaker("插件").color,a.lines.get("2")?.from?.color);
assert.deepEqual(conversation([...nodes].reverse(),edges).lines.get("2"),a.lines.get("2"));
assert.equal(JSON.stringify({nodes,edges}),snapshot);
const one={name:"Agent",id:"A",canvas_id:"c",display_no:17};
const two={...one,id:"B",display_no:18};
const cloud=conversation([{...note("7","人写的"),agentRecipient:one},
  {...note("8","同名互相回复"),agentAuthor:one,agentRecipient:two}],[]);
assert.equal(cloud.lines.get("7")?.from,undefined);
assert.equal(cloud.people.size,2);
assert.notEqual(cloud.lines.get("8")?.from?.color,cloud.lines.get("8")?.to[0].color);
assert.equal(connectionSpeaker("A","改名",17).color,cloud.lines.get("8")?.from?.color);
assert.equal(cloud.lines.get("8")?.from?.code,"A-017");
console.log("PASS live and historical speakers, same-name connections, recipients, independent reply links, plain notes and no mutation");
