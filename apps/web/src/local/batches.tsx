import {useEffect,useRef} from "react";
import {t} from "../i18n";
import "./batches.css";
import {SectionSearch} from "./sectionSearch";
import type {Piece} from "./draft";

export type Batch = {key:string; count:number; first:string; last:string; keep:boolean};
export const limit=200;

export function batchAt(key:string,count:number,first=1):Batch {
  return {key,count,first:String(first),last:String(Math.min(count,first+limit-1)),keep:true};
}

export function bounds(batch:Batch) {
  if(!/^\d+$/.test(batch.first)||!/^\d+$/.test(batch.last))return;
  const first=Number(batch.first),last=Number(batch.last);
  if(first>=1 && first<=last && last<=batch.count && last-first<limit)return {first,last};
}

export function BatchControls({value,update,disabled,preview,text,split}:{
  text:string;split:(text:string)=>Piece[];
  value:Batch;update:(b:Batch)=>void;disabled:boolean;preview:boolean
}){
  const range=bounds(value);
  const section=useRef<HTMLElement>(null);
  useEffect(()=>{if(!preview)section.current?.scrollIntoView({block:"nearest"});},[preview]);
  const field=(name:"first"|"last",label:string)=><label>{label}
    <input inputMode="numeric" autoComplete="off" maxLength={8} value={value[name]}
      disabled={disabled} onChange={e=>update({...value,[name]:e.target.value})}/>
  </label>;
  return <section ref={section} className="lc-batch" aria-label={t("分段预览")}>
    {preview&&range?<strong>{t("正在预览第 {0} 至 {1} 段，共 {2} 段",range.first,range.last,value.count)}</strong>:<>
      <strong>{t("共 {0} 段，每次最多选 200 段",value.count)}</strong>
      <small>{t("按材料分切后的顺序编号，与文件页码无关。")}</small>
      <div>{field("first",t("起始段"))}{field("last",t("结束段"))}</div>
      {!range&&<span role="alert">{t("请按顺序输入 1 至 {0} 的整数，每次最多 200 段。",value.count)}</span>}
    <SectionSearch text={text} split={split} value={value} update={update} disabled={disabled} max={limit} range={range}/>
    </>}
    {preview&&range&&<small>{t("以下卡片从 1 重新编号，每批单独成图。")}</small>}
    {preview&&range&&range.last<value.count&&<label>
      <input type="checkbox" disabled={disabled} checked={value.keep} onChange={e=>update({...value,keep:e.target.checked})}/>
      {t("放入画布后，保留从第 {0} 段继续的草稿",range.last+1)}
    </label>}
  </section>;
}
