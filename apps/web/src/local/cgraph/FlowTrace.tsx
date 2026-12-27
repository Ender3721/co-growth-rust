import {useEffect,useState} from "react";
import {ArrowRight,ChevronLeft,ChevronRight,Copy,CornerDownRight,Pause,Play,RotateCcw} from "lucide-react";
import type {FlowPlan,FlowReport} from "@co-growth/contracts/graph";
import {copyPlainText} from "../../textClipboard";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";
import {opName,portName} from "./flowLabels";

function Values({values}:{values:string[]}){
  if(!values.length)return <em>{t("没有匹配项")}</em>;
  const text=values.join(" · ");
  if(text.length<=160)return <span className="cg-flow-values">{text}</span>;
  return <details><summary>{t("{0} 条，展开查看",values.length)}</summary><pre>{values.join("\n")}</pre></details>;
}

export function FlowTrace({draft,plan,report}:{draft:CanvasDraft;plan:FlowPlan;report:FlowReport}){
  const [index,select]=useState(0),[playing,play]=useState(false);
  const [copied,note]=useState("");
  const last=report.rounds.length-1;
  const round=report.rounds[index];
  const nodes=new Map(draft.nodes.map(n=>[n.id,n]));
  const title=(id:string)=>nodes.get(id)?.title||id;
  const edges=new Map(draft.edges.map(e=>[e.id,e]));
  const ops=new Map(plan.nodes.map(n=>[n.id,n.op]));
  const ports=new Map(plan.edges.map(e=>[e.id,e.port]));
  const active=new Set(plan.edges.filter(e=>e.port==="data").map(e=>edges.get(e.id)?.target));
  const prior=report.rounds.slice(0,index).flatMap(r=>r.edges.filter(e=>ports.get(e.id)==="feedback"));
  const pending=new Map<string,string[]>();
  for(const step of report.rounds)for(const node of step.nodes){
    if(node.waiting?.length)pending.set(node.id,node.waiting);else pending.delete(node.id);
  }
  const copyText=report.outputs.map(out=>(report.outputs.length>1?title(out.id)+"\n":"")+out.values.join("\n")).join("\n\n");
  useEffect(()=>{
    if(!playing)return;
    if(index===last){play(false);return;}
    const timer=window.setTimeout(()=>select(index+1),1850);
    return ()=>window.clearTimeout(timer);
  },[index,last,playing]);
  const pick=(i:number)=>{play(false);select(i);};
  return <div className="cg-flow-trace">
    <section className="cg-flow-steps">
      <div className="cg-flow-stepbar">
        <h3 aria-live="polite">{t("第 {0} / {1} 轮",index+1,last+1)}</h3>
        {last>0&&<div>
          <button onClick={()=>pick(index-1)} disabled={index===0} title={t("上一轮")} aria-label={t("上一轮")}><ChevronLeft size={17}/></button>
          <button onClick={()=>{if(!playing&&index===last)select(0);play(!playing);}}>
            {playing?<Pause size={14}/>:<Play size={14}/>}{playing?t("暂停"):t("回放")}</button>
          <button onClick={()=>pick(index+1)} disabled={index===last} title={t("下一轮")} aria-label={t("下一轮")}><ChevronRight size={17}/></button>
        </div>}
      </div>
      {last>0&&<div className="cg-flow-progress">{report.rounds.map((_,i)=>
        <button key={i} aria-label={t("查看第 {0} 轮",i+1)} aria-current={i===index?"step":undefined}
          className={i<=index?"seen":""} onClick={()=>pick(i)}/>)}</div>}
      <ol key={index} className="cg-flow-events">
        {round.nodes.map((event,i)=>{
          const op=ops.get(event.id)!;
          const text=nodes.get(event.id)?.content;
          const input=(op==="frequency"||op==="inbox")&&!active.has(event.id)||op==="filter"||op==="when";
          const sends=round.edges.filter(message=>edges.get(message.id)?.source===event.id);
          const excluded=[...new Set(prior.filter(e=>edges.get(e.id)?.target===event.id).flatMap(e=>e.values))];
          return <li key={event.id} data-node={event.id}>
            <span className="cg-flow-number">{i+1}</span>
            <h4>{title(event.id)}{!title(event.id).endsWith(opName(op))&&<small>{opName(op)}</small>}</h4>
            {input&&text&&<details className="cg-flow-input"><summary>{op==="filter"?t("筛选关键词"):op==="when"?t("触发条件"):t("输入正文")}</summary><pre>{text}</pre></details>}
            {op==="frequency"&&!!excluded.length&&<div className="cg-flow-excluded"><RotateCcw size={13}/>{t("已排除")}<Values values={excluded}/></div>}
            {event.waiting?.length?<div className="cg-flow-excluded">{t("还在等待")}<Values values={event.waiting}/></div>:
              op==="when"&&!event.values.length?<em>{t("已触发，不再重复发送")}</em>:<Values values={event.values}/>}
            {!!sends.length&&<div className="cg-flow-sends">
              {sends.map(message=>{
                const line=edges.get(message.id)!,port=ports.get(message.id)!;
                const label=portName(port);
                return <div key={line.id} className="cg-flow-send" data-edge={line.id} data-port={port}>
                  <span title={line.description||line.id}>
                    {port==="feedback"?<RotateCcw size={14}/>:<CornerDownRight size={14}/>}
                    {line.label&&!label.includes(line.label)?line.label+" · "+label:label}
                    <ArrowRight size={13}/>{title(line.target)}
                  </span>
                  {message.values.length?<Values values={message.values}/>:<em>{t("本轮未发出消息")}</em>}
                </div>;
              })}
            </div>}
          </li>;
        })}
      </ol>
    </section>
    <section className="cg-flow-outputs">
      <div className="cg-flow-stepbar"><h3>{report.stop==="limit"?t("部分结果"):t("最终结果")}</h3>
        <button disabled={!copyText} onClick={async e=>{
          try{await copyPlainText(copyText,e.currentTarget.closest("dialog")!);note(t("已复制"));}
          catch{note(t("复制失败，请手动选择结果。"));}
        }}><Copy size={14}/>{t("复制结果")}</button>
      </div>
      {copied&&<small role="status">{copied}</small>}
      {report.stop==="limit"&&<p role="alert">{t("已到 32 轮上限，还有数据未处理。")}</p>}
      {report.outputs.map(out=><div key={out.id} data-output={out.id}>
        <h4>{title(out.id)}</h4>
        <pre>{out.values.length?out.values.join("\n"):t("没有匹配项")}</pre>
      </div>)}
      {pending.size>0&&<div className="cg-flow-pending">
        <h4>{t("尚未触发")}</h4>
        {[...pending].map(([id,missing])=><div key={id}>
          <b>{title(id)}</b><small>{t("还在等待")}</small><Values values={missing}/>
        </div>)}
      </div>}
    </section>
  </div>;
}
