import {useState} from "react";
import {feedbackBatch,feedbackDetail,feedbackPage,type FeedbackDetail,type FeedbackView} from "@co-growth/contracts/product-feedback";
import {intlLocale,t} from "../../i18n";
import {Images} from "./Feedback";
import {Confirm,Status,Tabs,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";

const labels={active:"全部",pending:"处理中",done:"已处理",deleted:"已删除"};
const actions={done:"标记已处理",pending:"重新处理",delete:"删除",restore:"恢复"};
function Process({entry,close}:{entry:FeedbackDetail;close:()=>void}){
  const [action,ask]=useState<keyof typeof actions>(),[note,write]=useState(""),[release,version]=useState("");
  const submit=useSubmit(),[request,id]=useState(()=>crypto.randomUUID());
  useDraft(!!note||!!release);
  return <section className="mg-card">
    {!entry.deleted&&<>
      <label>{t("处理说明")}<textarea value={note} maxLength={4000} onChange={e=>{write(e.target.value);id(crypto.randomUUID());}}/></label>
      <label>{t("版本号（选填）")}<input value={release} maxLength={80} onChange={e=>{version(e.target.value);id(crypto.randomUUID());}}/></label>
    </>}
    <div className="mg-row">
      {entry.deleted?<button onClick={()=>ask("restore")}>{t("恢复")}</button>:<>
        {entry.status==="pending"?<button className="mg-primary" onClick={()=>ask("done")}>{t("标记已处理")}</button>:
          <button onClick={()=>ask("pending")}>{t("重新处理")}</button>}
        <button className="mg-danger" onClick={()=>ask("delete")}>{t("删除")}</button>
      </>}
    </div>
    {action&&<Confirm title={t(actions[action])} action={actions[action]} disabled={submit.busy} close={()=>{ask(undefined);submit.clear();id(crypto.randomUUID());}}
      confirm={()=>submit.run(async call=>{
        const body=feedbackBatch.parse({request_id:request,items:[{id:entry.id,version:entry.version}],action,note,release});
        await call({action:"process",body,confirmed:true});close();
      })}>
      <p>{entry.reporter} · {entry.message.slice(0,150)}</p><p>{note}</p><Status {...submit}/>
    </Confirm>}
  </section>;
}
function Entry({id,writable,back}:{id:string;writable:boolean;back:()=>void}){
  const read=useRemote<unknown>({action:"adminDetail",id});
  const entry=feedbackDetail.safeParse(read.data).data;
  return <>
    <button onClick={back}>{t("返回列表")}</button><Status {...read}/>
    {entry&&<>
      <h3>{entry.reporter}</h3>
      <small>{new Date(entry.submitted_at).toLocaleString(intlLocale())} · v{entry.version}</small>
      <p className="mg-wrap">{entry.message}</p><Images values={entry.screenshots}/>
      {entry.history.map(e=><section key={e.version} className="mg-entry">
        <b>{e.actor} · {new Date(e.at).toLocaleString(intlLocale())} {e.release}</b>
        <p className="mg-wrap">{e.note}</p><Images values={e.screenshots}/>
      </section>)}
      {writable&&<Process entry={entry} close={back}/>}
    </>}
  </>;
}
export default function Inbox({writable}:{writable:boolean}){
  const [view,filter]=useState<FeedbackView>("active"),[stack,pages]=useState<Record<string,string>[]>([]);
  const [id,choose]=useState("");
  const read=useRemote<unknown>({action:"adminList",query:{view,...stack[stack.length-1]}});
  const items=feedbackPage.safeParse(read.data).data;
  if(id)return <Entry id={id} writable={writable&&!!items?.can_manage} back={()=>{choose("");read.reload();}}/>;
  return <>
    <Tabs labels={items?.can_view_deleted?labels:{active:labels.active,pending:labels.pending,done:labels.done} as typeof labels}
      value={view} change={v=>{filter(v);pages([]);}}/>
    <Status {...read}/>
    {items&&!items.items.length&&<p>{t("当前列表为空。")}</p>}
    {items?.items.map(row=><div className="mg-between mg-entry" key={row.id}>
      <div className="mg-grow"><b>{row.preview||t("截图反馈")}</b><br/>
        <small>{row.reporter} · {new Date(row.submitted_at).toLocaleDateString(intlLocale())} · {t(row.status==="confirmed"?"已确认":labels[row.status])}</small></div>
      <button onClick={()=>choose(row.id)}>{t("查看")}</button>
    </div>)}
    <div className="mg-row">
      {!!stack.length&&<button onClick={()=>pages(stack.slice(0,-1))}>{t("上一页")}</button>}
      {items?.next&&<button onClick={()=>pages([...stack,{before:items.next!,...(items.next_rank===null?{}:{rank:String(items.next_rank)})}])}>{t("下一页")}</button>}
    </div>
  </>;
}
