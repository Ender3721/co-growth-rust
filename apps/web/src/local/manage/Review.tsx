import {useState} from "react";
import {reviewQueue,reviewItem,reviewDecision,type ReviewItem} from "@co-growth/contracts/trace-review";
import {t,intlLocale} from "../../i18n";
import {SharedSnapshot,type Snapshot} from "../online/SharedSnapshot";
import {Confirm,Status,Tabs,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";

const labels={pending:"待审核",approved:"已通过",rejected:"未通过"};
function Decision({item,close,writable}:{item:ReviewItem;close:()=>void;writable:boolean}){
  const info=useRemote<ReviewItem&{snapshot:Snapshot["snapshot"]}>({action:"reviewTrace",id:item.id,query:{version:String(item.version)}});
  const submit=useSubmit();
  const [reason,set]=useState(""),[action,ask]=useState<"approved"|"rejected">();
  const detail=reviewItem.safeParse(info.data).data;
  useDraft(!!reason);
  return <>
    <button disabled={submit.busy} onClick={()=>{if(!reason||confirm(t("放弃未保存的修改？")))close();}}>{t("返回审核列表")}</button>
    <Status {...info}/>
    {detail&&info.data&&<>
      <h3>{detail.title}</h3><small>{detail.author} · v{detail.version} · {t(labels[detail.status])}</small>
      <p className="mg-wrap">{detail.introduction}</p>
      <div className="mg-card mg-scroll"><SharedSnapshot title={detail.title} snapshot={info.data.snapshot}/></div>
      {detail.reason&&<p>{detail.reason}</p>}
      {writable&&detail.status==="pending"&&<>
        <label>{t("不通过的原因")}<textarea value={reason} maxLength={600} onChange={e=>set(e.target.value)}/></label>
        <div className="mg-row">
          <button className="mg-primary" onClick={()=>ask("approved")}>{t("通过审核")}</button>
          <button disabled={!reason.trim()} onClick={()=>ask("rejected")}>{t("不通过")}</button>
        </div>
      </>}
      {action&&<Confirm title={t(action==="approved"?"确认公开这份内容？":"确认退回这份内容？")} close={()=>ask(undefined)}
        disabled={submit.busy} confirm={()=>submit.run(async call=>{
          const body=reviewDecision.parse({version:detail.version,decision:action,...(action==="rejected"?{reason}:{})});
          await call({action:"moderate",id:detail.id,body,confirmed:true});close();
        })}>
        <p>{detail.title} · v{detail.version}</p>{action==="rejected"&&<p>{reason}</p>}<Status {...submit}/>
      </Confirm>}
    </>}
  </>;
}
export default function Review({writable}:{writable:boolean}){
  const [status,filter]=useState<ReviewItem["status"]>("pending");
  const [stack,pages]=useState<string[]>([]),[item,select]=useState<ReviewItem>();
  const after=stack[stack.length-1];
  const read=useRemote<unknown>({action:"moderation",query:after?{status,after}:{status}});
  const list=reviewQueue.safeParse(read.data).data;
  if(item)return <Decision item={item} writable={writable} close={()=>{select(undefined);read.reload();}}/>;
  return <>
    <Tabs labels={labels} value={status} change={id=>{pages([]);filter(id);}}/>
    <Status {...read}/>
    {list&&!list.posts.length&&<p>{t("当前列表为空。")}</p>}
    {list?.posts.map(row=><div key={row.id} className="mg-between mg-entry">
      <div><b>{row.title}</b><br/><small>{row.author} · v{row.version} · {new Date(row.submitted_at).toLocaleString(intlLocale())}</small></div>
      <button onClick={()=>select(row)}>{t("查看")}</button>
    </div>)}
    <div className="mg-row">
      {!!stack.length&&<button onClick={()=>pages(stack.slice(0,-1))}>{t("上一页")}</button>}
      {list?.next&&<button onClick={()=>pages([...stack,list.next!])}>{t("下一页")}</button>}
    </div>
  </>;
}
