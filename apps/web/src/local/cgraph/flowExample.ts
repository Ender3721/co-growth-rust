import type {FlowPlan} from "@co-growth/contracts/graph";
import type {CanvasDraft} from "../../types";
import {emptyDocument,encodeDocument} from "./document";
import type {Syntax} from "./format";
import {roster,weeklyReview} from "./practicalExamples";

export const examples={example:flowExample,signals:signalExample,weekly:weeklyReview,roster};
export type ExampleName=keyof typeof examples;
export function isExample(value:string):value is ExampleName{
  return Object.prototype.hasOwnProperty.call(examples,value);
}

// This is ordinary, editable CGraphX. The runtime never checks sample IDs,
// titles or labels. Use the exact same encoder for a new file and a re-save.
export async function flowExample(syntax:Syntax){
  const en=syntax==="en";
  const doc=emptyDocument(syntax,"cgraphx");
  const texts=en?[
    ["A · Count words","cards links cards feedback cards notes links notes links cards"],
    ["B · Pick a topic","Pick the most or least frequent word. Send it to A to skip next round."],
    ["C · Topic list","Collect one result per round."],
  ]:[
    ["A · 统计词频","节点 关系 节点 反馈 节点 说明 关系 说明 关系 节点"],
    ["B · 选出主题","选出最高频或最低频的词，传回 A，下一轮跳过它。"],
    ["C · 主题清单","每轮收下一条结果，按收到的顺序排列。"],
  ];
  const draft:CanvasDraft={
    title:en?"Topics from tags":"从标签提取主题",
    nodes:texts.map(([title,content],i)=>({id:["A","B","C"][i],type:"note",title,content,
      x:[-635,-100,345][i],y:-105,width:290,height:210})),
    edges:[
      {id:"terms",source:"A",target:"B",label:en?"Names":"名称",description:en?"Words in order of first appearance.":"按第一次出现的顺序传递词名。"},
      {id:"totals",source:"A",target:"B",label:en?"Counts":"次数",description:en?"One count for each name.":"按相同顺序传递每个词的次数。"},
      {id:"skip",source:"B",target:"A",label:en?"Feedback":"反馈",description:en?"Skip the selected word next time.":"从下一轮开始排除选中的词。"},
      {id:"result",source:"B",target:"C",label:en?"Result":"结果",description:en?"Selected word and count.":"传递本轮的词名和次数。"},
    ].map(e=>({...e,directed:true})),
  };
  const plan:FlowPlan={version:1,nodes:[{id:"A",op:"frequency"},{id:"B",op:"highest"},{id:"C",op:"collect"}],
    edges:[{id:"terms",port:"names"},{id:"totals",port:"counts"},{id:"skip",port:"feedback"},{id:"result",port:"data"}]};
  return (await encodeDocument(doc,draft,false,syntax,"cgraphx",plan)).bytes;
}

export async function signalExample(syntax:Syntax){
  const en=syntax==="en";
  const doc=emptyDocument(syntax,"cgraphx");
  const seed=en?"Draft complete":"初稿完成";
  const a=en?"Check sources":"核对来源",b=en?"Review figures":"检查图表";
  const positions:[string,string,string,number,number][]=[
    ["A",en?"Messages":"接收新消息",seed,0,0],
    ["B",a,seed,-475,0],
    ["C",b,seed,475,0],
    ["D",en?"Prepare for publication":"准备发布",a+"\n"+b,0,-310],
    ["E",en?"Review log":"流程记录",en?"Collect new messages in order.":"依次收下每轮出现的新消息。",0,310],
  ];
  const draft:CanvasDraft={
    title:en?"Simulate a review workflow":"推演文稿流程",
    nodes:positions.map(([id,title,content,x,y])=>({id,type:"note",title,content,x:x-140,y:y-86,width:280,height:172})),
    edges:["B","C","D"].flatMap(id=>[
      {id:"to"+id,source:"A",target:id,directed:true,label:en?"Check":"判断",description:en?"Test new messages against this card's conditions.":"用新消息匹配卡片正文中的条件。"},
      {id:"from"+id,source:id,target:"A",directed:true,label:en?"Reply":"反馈",description:en?"Return the title once all conditions are met.":"条件集齐后，将标题传回接收节点。"},
    ]),
  };
  draft.edges.push({id:"log",source:"A",target:"E",directed:true,label:en?"Record":"记录"});
  const plan:FlowPlan={version:1,nodes:[{id:"A",op:"inbox"},{id:"B",op:"when"},{id:"C",op:"when"},{id:"D",op:"when"},{id:"E",op:"collect"}],
    edges:draft.edges.map(e=>({id:e.id,port:e.target==="A"?"feedback":"data"}))};
  return (await encodeDocument(doc,draft,false,syntax,"cgraphx",plan)).bytes;
}
