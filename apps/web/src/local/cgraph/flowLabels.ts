import type {FlowFailure,FlowOp,FlowPort} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";

export const opName=(op:FlowOp)=>({
  inbox:t("接收新消息"),when:t("条件触发"),
  input:t("输入正文"),split:t("拆成词语"),filter:t("筛选含关键词的行"),unique:t("去重"),sort:t("文字排序"),
  count:t("统计条数"),frequency:t("统计词频"),highest:t("取最高频"),lowest:t("取最低频"),collect:t("收集结果"),
})[op];
export const portName=(port:FlowPort)=>({
  data:t("数据"),names:t("名称"),counts:t("次数"),feedback:t("下一轮反馈"),
})[port];
export const opHelp=(op:FlowOp)=>({
  inbox:t("每条消息只传一次。首轮读取数据线或正文，之后接收反馈。"),
  when:t("正文每行写一个条件。全部收到后，把标题发出一次。"),
  input:t("每行正文作为一条输入，跳过空行。"),
  split:t("按空白或标点拆开收到的文字。"),
  filter:t("卡片正文是关键词，只传出包含它的行。"),
  unique:t("保留每条文字第一次出现的位置。"),
  sort:t("按 Unicode 顺序排列文字。"),
  count:t("输出本轮收到的总条数。"),
  frequency:t("统计收到的词。没有数据线时读取自己的正文。"),
  highest:t("从同一节点接入名称和次数，选最常见的词。"),
  lowest:t("从同一节点接入名称和次数，选最少见的词。"),
  collect:t("按轮次收集收到的结果。"),
})[op];

export function describeFailure(problem:FlowFailure,draft:CanvasDraft){
  const message={
    plan:t("请检查运行设置中的版本和重复标识。"),
    size:t("一次最多运行 64 个节点、256 条连线，输入合计不超过 64 KB。"),
    endpoint:t("请为这条线两端的卡片都选择操作，或改为仅作关系。"),
    direction:t("这条线没有方向。请在画布上为它指定方向。"),
    port:t("传值方式与两端的操作不匹配。请检查方向和传值类型。"),
    pair:t("请从同一个统计词频节点接入两条线，分别传名称和次数。"),
    feedback:t("反馈应指回给它提供名称和次数的统计词频节点。"),
    incoming:t("请接入至少一条数据线。"),
    empty:t("请先在画布上填写这张卡片的正文。"),
    keyword:t("请把筛选用的关键词写在这张卡片的正文里。"),
    condition:t("请用一行标题写要发出的消息，正文每行写一个触发条件。"),
    cycle:t("数据线形成了循环。请断开回路，或把返回接收节点或统计节点的线设为下一轮反馈。"),
    budget:t("中间数据过多，已停止运行。请缩短输入或减少重复传递。"),
  }[problem.code];
  const node=draft.nodes.find(n=>n.id===problem.node);
  const edge=draft.edges.find(e=>e.id===problem.edge);
  if(node)return (node.title||node.id)+" · "+message;
  if(edge)return (edge.label||t("连线"))+" ("+edge.id+") · "+message;
  return message;
}
