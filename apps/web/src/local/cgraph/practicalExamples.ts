import type {FlowOp,FlowPlan,FlowPort} from "@co-growth/contracts/graph";
import type {CanvasDraft} from "../../types";
import {emptyDocument,encodeDocument} from "./document";
import type {Syntax} from "./format";

type Card=[id:string,op:FlowOp,x:number,y:number,title:string,content:string];
type Line=[id:string,from:string,to:string,port:FlowPort|null,label:string,description:string];
async function example(syntax:Syntax,title:string,cards:Card[],lines:Line[]){
  const draft:CanvasDraft={
    title,
    nodes:cards.map(([id,,x,y,title,content])=>({id,type:"note",x,y,width:270,height:210,title,content})),
    edges:lines.map(([id,source,target,port,label,description])=>({id,source,target,label,description,directed:!!port}))
  };
  const plan:FlowPlan={
    version:1,nodes:cards.map(([id,op])=>({id,op})),
    edges:lines.flatMap(([id,,,port])=>port?[{id,port}]:[])
  };
  return (await encodeDocument(emptyDocument(syntax,"cgraphx"),draft,false,syntax,"cgraphx",plan)).bytes;
}

export function weeklyReview(syntax:Syntax){
  const en=syntax==="en";
  return example(syntax,en?"Weekly review":"周会复盘",[
    ["notes","input",-760,-280,en?"Meeting notes":"周会记录",en?
      "[Todo] Lin · Check the export\n[Done] Mo · Update the guide\n[Todo] Kai · Test sync\n[Todo] Lin · Check the export":
      "[待办] 林澈 · 核对导出文件\n[完成] 莫雨 · 更新使用指南\n[待办] 凯文 · 复测同步\n[待办] 林澈 · 核对导出文件"],
    ["keyword","filter",-340,-280,en?"Keep lines containing":"保留含关键词的行",en?"[Todo]":"[待办]"],
    ["distinct","unique",80,-280,en?"Remove repeats":"合并重复待办",en?"Keep the first occurrence of each task.":"同一项待办只保留第一次出现的记录。"],
    ["actions","collect",500,-280,en?"Action list":"待办清单",en?"Copy the list from Details for the team.":"在运行详情中复制清单，发给参会同事。"],
    ["tags","frequency",-760,90,en?"Issue tags":"本周反馈标签",en?"Export Search Sync Export Search Export":"导出 搜索 同步 导出 搜索 导出"],
    ["rank","highest",-120,90,en?"Pick the top issue":"选出高频问题",en?"Send the top tag back so the next round can pick a new one.":"把已选的标签传回去，下一轮继续找新的问题。"],
    ["priorities","collect",500,90,en?"Feedback priorities":"反馈优先级",en?"Review the most common issues first.":"按提及次数排列，周会上优先讨论高频问题。"],
  ],[
    ["entries","notes","keyword","data",en?"Lines":"逐行传递",en?"Each nonempty line is a meeting entry.":"每一条非空记录单独传给筛选节点。"],
    ["matches","keyword","distinct","data",en?"Open tasks":"待办项",en?"Only lines containing the keyword reach this step.":"筛选出含关键词的记录，交给下一步去重。"],
    ["tasks","distinct","actions","data",en?"Unique":"去重结果",en?"Send each task once, in the order it first appeared.":"按第一次出现的顺序传递待办，每项只传一次。"],
    ["names","tags","rank","names",en?"Tags":"标签名称",en?"One name for each issue still in the running.":"按首次出现的顺序传递还未入选的标签。"],
    ["counts","tags","rank","counts",en?"Mentions":"提及次数",en?"The counts correspond to the tags on the other line, in order.":"与上方的标签名称一一对应，数字是这个问题被提到的次数。"],
    ["exclude","rank","tags","feedback",en?"Skip next":"下轮排除",en?"Exclude this tag from all later rounds.":"把本轮选中的标签传回去，后续不再重复统计它。"],
    ["priority","rank","priorities","data",en?"Issue and count":"问题与次数",en?"Append the chosen tag and its count to the list.":"每轮把选中的问题和提及次数加到清单末尾。"],
    ["context","actions","priorities",null,en?"Review together":"会上对照",en?"Check the action list against recurring issues. This link carries no data.":"复盘时对照两份清单，看看高频问题是否已有负责人。这条线只作说明。"],
  ]);
}

export function roster(syntax:Syntax){
  const en=syntax==="en";
  return example(syntax,en?"Combine registrations":"整理报名名单",[
    ["online","input",-760,-280,en?"Online registrations":"线上报名",en?"Lin\nAlex\nSam\nAlex":"林澈\n周宁\n莫雨\n周宁"],
    ["desk","input",-760,90,en?"At the venue":"现场补录",en?"Sam\nRae\nKai":"莫雨\n方可\n凯文"],
    ["merge","unique",-340,-95,en?"Deduplicate":"合并去重",en?"Use a unique name or ID per line. Exact repeats count once.":"每行一个姓名或报名编号。完全相同的记录只算一次，同名时请用编号。"],
    ["order","sort",80,-280,en?"Sort entries":"按文字排序",en?"Sort by Unicode for a consistent order.":"按 Unicode 顺序排列，便于对照核查。"],
    ["total","count",80,90,en?"Count entries":"统计人数",en?"Count after removing duplicates.":"只统计去重后的报名记录。"],
    ["list","collect",500,-280,en?"Check-in list":"签到名单",en?"Copy the list from Details for check-in.":"在运行详情中复制名单，用于现场签到。"],
    ["seats","collect",500,90,en?"Seats needed":"所需座位",en?"Reserve one seat per registration.":"按每条报名记录一个座位准备。"],
  ],[
    ["web","online","merge","data",en?"Online":"线上名单",en?"Pass each online registration to the combined list.":"逐行读入线上名单，空行会跳过。"],
    ["local","desk","merge","data",en?"Walk-ins":"补报名单",en?"Add walk-ins, including people who may already be registered.":"现场新增的记录与线上记录一起去重。"],
    ["sort","merge","order","data",en?"Entries":"去重名单",en?"Send the unique registrations for sorting.":"把不重复的报名记录发给排序节点。"],
    ["count","merge","total","data",en?"Entries":"同一份名单",en?"Count the same entries that were sent for sorting.":"把同一份去重结果同时交给计数节点。"],
    ["sorted","order","list","data",en?"Sorted":"有序名单",en?"Send the sorted check-in list.":"把排好顺序的报名记录写入签到名单。"],
    ["number","total","seats","data",en?"Headcount":"人数",en?"Only the total is needed to plan seating.":"只传总人数，便于安排座位。"],
  ]);
}
