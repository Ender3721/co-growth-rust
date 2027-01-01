import {useState} from "react";
import type {AccountModule} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Status} from "./controls";
import {useRemote} from "./service";
import {number} from "./Information";

type User={id:string;display_name:string;email:string};
type Report={summary:Record<string,number>;daily:{day:string;active_users:number;events:number}[];recent_previews:User[]};
function List({rows,label}:{rows:User[];label:string}){
  return <details className="mg-card">
    <summary>{label} · {rows.length}</summary>
    {rows.map(u=><div key={u.id} className="mg-between"><span>{u.display_name}</span><small>{u.email}</small></div>)}
  </details>;
}
export default function Statistics({panel}:{panel:AccountModule["panels"][number]}){
  const [days,choose]=useState(panel.periods?.[1]??30);
  const query={days:String(days)};
  const report=useRemote<Report>({action:"analytics",query}),usage=useRemote<{masked_users:User[]}>({action:"aiUsage",query});
  const max=Math.max(1,...(report.data?.daily.map(v=>v.active_users)??[]));
  return <>
    <div className="mg-between">
      <h3>{t(panel.title)}</h3>
      <div className="mg-tabs">
        {panel.periods?.map(d=><button key={d} aria-pressed={days===d} onClick={()=>choose(d)}>{t("{0} 天",d)}</button>)}
      </div>
    </div>
    <Status {...report}/>
    {report.data&&<>
      <div className="mg-grid mg-numbers">{panel.columns?.map(({key,label})=><div key={key} className="mg-card">
        <small>{t(label)}</small><strong>{number(report.data!.summary[key])}</strong></div>)}</div>
      <section className="mg-card">
        <h3>{t("每日活跃与事件")}</h3>
        <div className="mg-scroll">{report.data.daily.map(row=><div className="mg-row" key={row.day}>
          <time>{row.day.slice(0,10)}</time><progress aria-label={t("活跃用户")} className="mg-grow" max={max} value={row.active_users}/>
          <span>{number(row.active_users)} · {number(row.events)}</span></div>)}</div>
      </section>
      <List label={t("近期用户（已遮盖）")} rows={report.data.recent_previews}/>
    </>}
    <Status {...usage}/>
    {usage.data&&<List label={t("模型使用者（已遮盖）")} rows={usage.data.masked_users}/>}
  </>;
}
