import {useState} from "react";
import {
  MODEL_REVIEW_METRICS,modelReviewListSchema,modelReviewRequestSchema,modelReviewSaveResponseSchema,
  type ModelReviewSummary,type ModelReviewScores,type ModelReviewMetric
} from "@co-growth/contracts/model-review";
import {t} from "../../i18n";
import {Status,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";
const labels:Record<ModelReviewMetric,string>={
  cost:"成本效益",long_context:"长上下文",knowledge_effectiveness:"知识有效性",inference_speed:"推理速度",
  coding_ability:"编程能力",multimodal_ability:"多模态能力",stability:"稳定性",multi_turn_resilience:"多轮对话"
};
function Chart({scores}:{scores:ModelReviewScores|null}){
  const point=(i:number,size:number)=>{
    const rad=i*Math.PI/4;
    return [72+Math.sin(rad)*size,72-Math.cos(rad)*size];
  };
  const points=(radius:number)=>MODEL_REVIEW_METRICS.map((k,i)=>point(i,radius*(scores?.[k]??10)/10).join(",")).join(" ");
  return <svg width="132" viewBox="0 0 144 144" aria-hidden="true" className="mg-radar">
    {[15,30,45,60].map(r=><polygon key={r} points={MODEL_REVIEW_METRICS.map((_,i)=>point(i,r).join(",")).join(" ")} stroke="var(--line)" fill="none"/>)}
    {MODEL_REVIEW_METRICS.map((k,i)=>{const [x,y]=point(i,60);return <path key={k} d={`M72 72L${x} ${y}`} stroke="var(--line)"/>;})}
    {scores&&<polygon points={points(60)} stroke="var(--teal)" strokeWidth="2" fill="var(--teal)" fillOpacity=".21"/>}
  </svg>;
}
function Edit({row,finish}:{row:ModelReviewSummary;finish:(saved:boolean)=>void}){
  const [scores,update]=useState<ModelReviewScores>(()=>Object.fromEntries(MODEL_REVIEW_METRICS.map(k=>[k,row.my_review?.[k]||5]))as ModelReviewScores);
  const [include,agree]=useState(row.my_review_included&&!!row.my_review);
  const [changed,dirty]=useState(false);
  const submit=useSubmit();
  useDraft(changed);
  return <section className="mg-card">
    <div className="mg-between">
      <div><h3>{row.label}</h3><small>{row.provider}</small><p>{t("1 分最低，10 分最高。成本得分越高代表越划算。")}</p></div>
      <Chart scores={scores}/>
    </div>
    <div className="mg-grid">{MODEL_REVIEW_METRICS.map(k=><label key={k}>
      <span className="mg-between">{t(labels[k])}<b>{scores[k]}</b></span>
      <input type="range" min={1} max={10} step={1} value={scores[k]} disabled={submit.busy}
        onChange={e=>{update({...scores,[k]:Number(e.target.value)});dirty(true);}}/>
    </label>)}</div>
    <label className="mg-check"><input type="checkbox" checked={include} onChange={e=>{agree(e.target.checked);dirty(true);}} disabled={submit.busy}/>
      {t("将这次评分计入公开平均分")}</label>
    <Status {...submit}/>
    <div className="mg-row mg-end">
      <button disabled={submit.busy} onClick={()=>{if(!changed||confirm(t("放弃未保存的修改？")))finish(false);}}>{t("取消")}</button>
      <button className="mg-primary" disabled={submit.busy} onClick={()=>submit.run(async call=>{
        const body=modelReviewRequestSchema.parse({model_id:row.id,model_label:row.label,provider:row.provider,scores,include_in_public:include});
        modelReviewSaveResponseSchema.parse(await call({action:"rate",body}));
        finish(true);
      })}>{t("保存评分")}</button>
    </div>
  </section>;
}
export default function Ratings(){
  const remote=useRemote<unknown>("reviews");
  const data=modelReviewListSchema.safeParse(remote.data).data;
  const [row,select]=useState<ModelReviewSummary>(),[text,set]=useState(""),[saved,note]=useState(false);
  const name=text.trim();
  const filtered=data?.models.filter(v=>(v.label+" "+v.provider+" "+v.id).toLowerCase().includes(name.toLowerCase()));
  if(row)return <Edit row={row} finish={ok=>{select(undefined);note(ok);if(ok){remote.reload();set("");}}}/>;
  return <>
    <div className="mg-row">
      <input type="search" className="mg-grow" maxLength={100} aria-label={t("查找或添加模型")} value={text} placeholder={t("查找或添加模型")} onChange={e=>set(e.target.value)}/>
      <button disabled={!name||!data} onClick={()=>{
        const id="community:"+encodeURIComponent(name.toLowerCase()).slice(0,145);
        select(data?.models.find(v=>v.id===id||v.label.toLowerCase()===name.toLowerCase())||
          {id,label:name,provider:"community",review_count:0,averages:null,my_review:null,my_review_included:false});
      }}>{t("添加其他模型")}</button>
    </div>
    <Status {...remote}/>
    {saved&&<p className="mg-ok" role="status">{t("评分已保存")}</p>}
    {filtered&&!filtered.length&&<p>{t("未找到相符的模型。可以输入模型全名添加。")}</p>}
    <div className="mg-grid mg-models">{filtered?.map(m=><section key={m.id} className="mg-card">
      <div className="mg-between"><h3>{m.label}</h3><small>{m.provider} · {m.review_count} {t("人评分")}</small></div>
      <div className="mg-model">
        <Chart scores={m.averages}/>
        <div>{MODEL_REVIEW_METRICS.map(k=><div key={k} className="mg-between"><small>{t(labels[k])}</small><b>{m.averages?.[k].toFixed(1)??"—"}</b></div>)}</div>
      </div>
      <button onClick={()=>select(m)}>{t(m.my_review?"修改我的评价":"评价模型")}</button>
    </section>)}</div>
  </>;
}
