import {t,intlLocale} from "../i18n";
type Metric={used:number;limit:number|null};
type TokenCounts={
  model_requests:number;pending_requests:number;input_tokens:number;output_tokens:number;
  input_reported_requests?:number;output_reported_requests?:number;cached_input_tokens:number;
  cache_reported_requests?:number;cache_reported_input_tokens?:number;cache_reported_hit_tokens?:number;cache_unreported_requests?:number;
};
type TokenPeriod=TokenCounts&{by_source?:{platform:TokenCounts;byok:TokenCounts;other?:TokenCounts}};
function tokenPair(row:TokenCounts){
  if(!row.model_requests)return t("暂无调用");
  const count=(n:number,reports?:number)=>reports===0?"—":n.toLocaleString(intlLocale());
  const input=count(row.input_tokens,row.input_reported_requests),output=count(row.output_tokens,row.output_reported_requests);
  if(input==="—"&&output==="—")return row.pending_requests===row.model_requests?t("进行中"):t("未上报");
  const reported=Math.min(row.input_reported_requests??row.model_requests,row.output_reported_requests??row.model_requests);
  return input+" / "+output+" Token"+(reported<row.model_requests?" · "+t("部分上报"):"");
}
function cacheRate(row:TokenCounts){
  const input=row.cache_reported_input_tokens??0,hit=row.cache_reported_hit_tokens;
  if(!row.model_requests)return t("暂无调用");
  if(input<=0||hit==null||hit<0||hit>input)return t("暂无可计算数据");
  const partial=row.cache_unreported_requests||row.pending_requests;
  return (100*hit/input).toLocaleString(intlLocale(),{maximumFractionDigits:1})+"%"+(partial?" · "+t("部分上报"):"");
}
function SourceUsage({today,total}:{today:TokenPeriod;total:TokenPeriod}){
  const labels={platform:"平台模型",byok:"托管的个人 API",other:"其他服务"};
  return <>
    {today.by_source&&total.by_source?<dl className="usage-by-source">
      {(["platform","byok","other"] as const).map(id=>{
        const day=today.by_source?.[id],all=total.by_source?.[id];
        if(!day||!all||(id==="other"&&!all.model_requests))return null;
        return <div key={id}><dt>{t(labels[id])}</dt>
          <dd>{t("今日")} · {tokenPair(day)}<br/>{t("累计")} · {tokenPair(all)}</dd></div>;
      })}
    </dl>:<small>{t("此版本尚未提供分来源用量。")}</small>}
    <small>{t("按来源列出输入 / 输出 Token，仅计入服务商已上报的数据。托管的个人 API 由服务商计费。")}</small>
    <small>{t("本机直连不经平台，不计入以上用量。请在对应服务商处核对。")}</small>
  </>;
}
export {cacheRate,tokenPair,SourceUsage,type Metric,type TokenPeriod};
