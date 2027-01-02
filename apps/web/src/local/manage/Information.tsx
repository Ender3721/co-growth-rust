import {RefreshCw} from "lucide-react";
import {CommunityContact} from "../../CommunityContact";
import {t,intlLocale} from "../../i18n";
import {Documents,usePolicies} from "./Policies";
import {useManager,useRemote,type Location} from "./service";
import {Status} from "./controls";

import {SourceUsage,type Metric,type TokenPeriod} from "../UsageBreakdown";
type Tokens=TokenPeriod&{model_requests:number;input_tokens:number;output_tokens:number;cached_input_tokens:number;cost_micro_cny:number;
  cache_reported_input_tokens:number;cache_reported_hit_tokens:number;cache_reported_requests:number;cache_unreported_requests:number;pending_requests:number};
type Usage={day:string;today:Tokens;total:Tokens;daily_budget_cny:number|null;budget_remaining_cny:number|null;
  canvases:Metric;monthly:{period_start:string;period_end:string;metrics:{cards:Metric;linked_graphs:Metric}}};
type Storage={used_bytes:number;quota_bytes:number|null;remaining_bytes:number|null;engineering_bytes:number;document_bytes:number;
  media_bytes:number;card_media_bytes:number;canvas_media_bytes:number;graph_media_bytes:number;version_media_bytes:number};

export const number=(n:number)=>Number.isFinite(n)?n.toLocaleString(intlLocale(),{maximumFractionDigits:2}):"—";
function bytes(n:number|null){
  if(n===null)return t("不限");
  const level=Math.min(3,Math.floor(Math.log(Math.max(1,n))/Math.log(1024)));
  return number(n/1024**level)+" "+["B","KB","MB","GB"][level];
}
function Breakdown({label,data}:{label:string;data:Tokens}){
  const reported=data.cache_reported_input_tokens;
  const rows=[
    ["请求次数",number(data.model_requests)],["输入 Token",data.input_reported_requests===0?"—":number(data.input_tokens)],["输出 Token",data.output_reported_requests===0?"—":number(data.output_tokens)],
    ["缓存命中 Token",data.cache_reported_requests?number(data.cached_input_tokens):"—"],
    ["缓存命中率",reported>0?number(100*data.cache_reported_hit_tokens/reported)+"%":t("暂无记录")],
    ["上报缓存的请求",number(data.cache_reported_requests)],["未上报缓存的请求",number(data.cache_unreported_requests)],
    ["进行中",number(data.pending_requests)],["估算费用","¥"+(data.cost_micro_cny/1e6).toFixed(4)]
  ];
  return <section className="mg-card mg-numbers"><h3>{label}</h3><div>{rows.map(([k,v])=>
    <div className="mg-between" key={k}><span>{t(k)}</span><b>{v}</b></div>)}</div></section>;
}
function UsagePage(){
  const usage=useRemote<Usage>("usage"),storage=useRemote<Storage>("storage");
  const data=usage.data,space=storage.data;
  const metrics=data?.monthly?.metrics;
  return <>
    <div className="mg-between">
      <small>{data?.day} · {t("北京时间")}</small>
      <button disabled={usage.busy||storage.busy} onClick={()=>{usage.reload();storage.reload();}}><RefreshCw size={14}/>{t("刷新")}</button>
    </div>
    <Status {...usage}/>
    {data&&<>
      <div className="mg-grid">
        <Breakdown label={t("今天")} data={data.today}/>
        <Breakdown label={t("累计")} data={data.total}/>
      </div>
      <small>{t("命中率只统计已上报的输入 Token。费用按平台模型定价估算。")}</small>
      <SourceUsage today={data.today} total={data.total}/>
      {data.daily_budget_cny!==null&&data.budget_remaining_cny!==null&&<p>{t("今日剩余额度")} · ¥{number(data.budget_remaining_cny)} / ¥{number(data.daily_budget_cny)}</p>}
      <section className="mg-card mg-numbers">
        <h3>{t("空间与本月创建量")}</h3>
        {data.monthly?.period_start&&<small>{t("北京时间 {0} 起，{1} 零点重置",data.monthly.period_start,data.monthly.period_end)}</small>}
        {Object.entries({"当前画布":data.canvases,"新增卡片":metrics?.cards,"新增联图":metrics?.linked_graphs}).map(([name,v])=>v&&
          <div className="mg-between" key={name}><span>{t(name)}</span><b>{number(v.used)} / {v.limit===null?t("不限"):number(v.limit)}</b></div>)}
      </section>
    </>}
    <Status {...storage}/>
    {space&&<section className="mg-card mg-numbers">
      <div className="mg-between"><h3>{t("云端存储")}</h3><b>{bytes(space.used_bytes)} / {bytes(space.quota_bytes)}</b></div>
      {space.quota_bytes!==null&&space.quota_bytes>0&&<progress style={{width:"100%"}} max={space.quota_bytes} value={space.used_bytes}/>}
      <div className="mg-grid">
        {Object.entries({"工程文件":space.engineering_bytes,"文档":space.document_bytes,"媒体附件":space.media_bytes}).map(([k,v])=>
          <div className="mg-between" key={k}><span>{t(k)}</span><b>{bytes(v)}</b></div>)}
      </div>
    </section>}
  </>;
}
function Contact(){
  const m=useManager(),policies=usePolicies(!m.account.offline);
  return <>
    <CommunityContact/>
    <section className="mg-card">
      <h3>{t("服务条款与隐私政策")}</h3>
      {m.account.offline&&<p>{t("联网后可读取最新协议。")}</p>}
      <Status {...policies}/>
      {policies.data&&<>
        <p>{policies.data.operator} · {policies.data.contact_email}</p>
        <p>{t("数据存储地区")} · {policies.data.storage_region}</p>
        <Documents catalog={policies.data}/>
      </>}
    </section>
  </>;
}
export default function Information({route}:{route:Location}){
  return route.page==="contact"?<Contact/>:<UsagePage/>;
}
