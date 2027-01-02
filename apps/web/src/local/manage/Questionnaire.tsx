import {useEffect,useRef,useState} from "react";
import {cardEditorCreateRequestSchema,cardEditorCreateResponseSchema} from "@co-growth/contracts/card-editor";
import {t} from "../../i18n";
import type {GemScale} from "../../personalGemTypes";
import {typeNames} from "../cardBrowse";
import {Status,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";

type Sheet={type:GemScale;min:number;max:number;questions:{id:string;text:string}[];framework:string;introduction:string;optionLabels:Record<number,string>};
type Dimension={label:string;level:string;score:number;description:string;recommendation:string;average:number;key:string};
type Score={type:GemScale;framework:string;dimensions:Dimension[];ranked_items:{label:string;score:number;level:string;rank:number}[]};
const size=6;
function result(report:Score,answers:Record<string,number>){
  const {type,framework,dimensions,ranked_items}=report;
  const ranked=[...dimensions].sort((a,b)=>b.score-a.score);
  const prominent=ranked.filter(v=>v.score>=60);
  const focus=(prominent.length?prominent:ranked).slice(0,2);
  const strongest=type==="work_orientation"?ranked_items.slice(0,5):focus;
  const title=t(type==="personality"?"我的大五人格倾向":type==="learning"?"我的学习倾向画像":"我的工作取向画像");
  const summary=t("目前比较突出的倾向有 {0}。分数仅用于自我观察。",strongest.map(v=>t(v.label)).join(" · "));
  const body=dimensions.map(d=>[t(d.label)+" "+d.score+"/100 · "+t(d.level),t(d.description),t(d.recommendation)].join("\n")).join("\n\n");
  const ranking=ranked_items.slice(0,5).map(d=>d.rank+". "+t(d.label)+" · "+d.score+" · "+t(d.level)).join("\n");
  return {card_type:type,title,summary,content:body+(ranking?"\n\n"+ranking:""),source_type:"self_report",
    profile_data:{version:2,method:"questionnaire",framework,completed_at:new Date().toISOString(),dimensions,ranked_items,responses:answers,
      disclaimer:t("结果仅用于自我观察和个性化辅助，不构成诊断或评价。")}};
}
export default function Questionnaire({type,cancel,saved}:{type:GemScale;cancel:()=>void;saved:()=>void}){
  const sheet=useRemote<Sheet>({action:"profileQuestions",id:type});
  const submit=useSubmit();
  const [answers,reply]=useState<Record<string,number>>({}),[page,change]=useState(0);
  const [report,show]=useState<ReturnType<typeof result>>();
  const head=useRef<HTMLHeadingElement>(null);
  const count=Object.keys(answers).length;
  useDraft(count>0);
  useEffect(()=>{head.current?.scrollIntoView({block:"start"});},[page,!!report]);
  const back=()=>{if(!count||confirm(t("放弃未保存的问卷答案？")))cancel();};
  if(!sheet.data)return <><Status {...sheet}/><button onClick={back}>{t("返回")}</button></>;
  const {questions,optionLabels,min,max,introduction}=sheet.data;
  const rows=questions.slice(page*size,(page+1)*size);
  const last=(page+1)*size>=questions.length;
  const values=Array.from({length:max-min+1},(_,i)=>min+i);
  return <>
    <h3 ref={head}>{t(typeNames[type])} · {t(report?"预览":"量表")}</h3>
    {!report?<>
      <p className="mg-note">{t(introduction)}</p>
      <div className="mg-row"><progress className="mg-grow" max={questions.length} value={count}/>{count} / {questions.length}</div>
      {rows.map((q,index)=><fieldset className="mg-card mg-answers" disabled={submit.busy} key={q.id}>
        <legend>{page*size+index+1}. {t(q.text)}</legend>
        <div className="mg-between"><small>{t(optionLabels[min]||String(min))}</small><small>{t(optionLabels[max]||String(max))}</small></div>
        <div className="mg-row">{values.map(score=><label key={score} title={t(optionLabels[score]||String(score))}>
          <input type="radio" name={q.id} checked={answers[q.id]===score} value={score} aria-label={score+" · "+t(optionLabels[score]||String(score))}
            onChange={()=>reply(prev=>({...prev,[q.id]:score}))}/><span>{score}</span></label>)}</div>
      </fieldset>)}
      {last&&<p className="mg-note">{t("点击预览会把答案交给账号服务计分。确认保存后，答案和结果将存入你的个人背景卡。")}</p>}
    </>:<>
      <section className="mg-card">
        <h3>{report.title}</h3><p>{report.summary}</p>
        <div className="mg-wrap">{report.content}</div>
        <small>{report.profile_data.disclaimer}</small>
      </section>
    </>}
    <div className="mg-sticky mg-between">
      <Status {...submit}/>
      <div className="mg-row">
        <button disabled={submit.busy} onClick={back}>{t("取消")}</button>
        {report?<><button disabled={submit.busy} onClick={()=>{submit.clear();show(undefined);}}>{t("返回修改")}</button>
          <button className="mg-primary" disabled={submit.busy} onClick={()=>submit.run(async call=>{
            const body=cardEditorCreateRequestSchema.parse(report);
            cardEditorCreateResponseSchema.parse(await call({action:"newCard",body}));
            saved();
          })}>{t("保存背景卡")}</button></>:<>
          {page>0&&<button disabled={submit.busy} onClick={()=>change(page-1)}>{t("上一组")}</button>}
          {!last?<button className="mg-primary" onClick={()=>change(page+1)} disabled={rows.some(q=>answers[q.id]===undefined)}>{t("下一组")}</button>:
            <button className="mg-primary" disabled={submit.busy||count!==questions.length} onClick={()=>submit.run(async call=>{
              const score=await call<Score>({action:"profileScore",id:type,body:{answers}});
              if(score.type!==type)throw Error(t("请重新读取问卷。"));
              show(result(score,answers));
            })}>{t("预览结果")}</button>}
        </>}
      </div>
    </div>
  </>;
}
