import {useEffect,useRef,useState} from "react";
import {X} from "lucide-react";
import {api,post} from "../../api";
import {t} from "../../i18n";
import {failure} from "../repository";
import type {StudyCard} from "./progress";

type Review={review_id:string;studied_at:string|number;result?:"learned"|"again";question_snapshot?:string;
  user_answer:string;feedback?:string;score?:number;review_suggestion?:string;reference_snapshot?:string};
type Page={reviews:Review[];next_cursor:string|null};

export function StudyHistory({path,card,close}:{path:string;card:StudyCard;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [remote,show]=useState(Boolean(card.cloud&&card.remoteAttempts));
  useEffect(()=>{const node=dialog.current!;node.showModal();return ()=>node.close();},[]);
  return <dialog ref={dialog} className="lc-panel lc-practice-history" aria-label={t("历史练习")}
    onCancel={e=>{e.preventDefault();close();}}>
    <div className="lc-row"><h3>{t("历史练习")} · {card.title}</h3>
      <button onClick={close} aria-label={t("关闭")}><X size={18}/></button></div>
    {card.cloud&&<div className="lc-buttons">
      <button aria-pressed={!remote} onClick={()=>show(false)}>{t("本机自评")} · {card.attempts??0}</button>
      <button aria-pressed={remote} onClick={()=>show(true)}>{t("账号练习")} · {card.remoteAttempts??0}</button>
    </div>}
    <HistoryPage key={String(remote)} path={path} card={card} remote={remote}/>
  </dialog>;
}
function HistoryPage({path,card,remote}:{path:string;card:StudyCard;remote:boolean}){
  const [items,display]=useState<Review[]>([]),[before,advance]=useState<string|null>();
  const [error,say]=useState(""),[busy,wait]=useState(false);
  const pending=useRef<AbortController|null>(null);
  async function load(){
    if(pending.current||before===null)return;
    const request=pending.current=new AbortController(),{signal}=request;
    wait(true);say("");
    try{
      const page=remote?await post<Page>("/online",{action:"studyHistory",card:card.remote,before},{signal}):
        await api<Page>(path+"/reviews/"+encodeURIComponent(card.id)+(before?"?before="+encodeURIComponent(before):""),{signal,cache:"no-store"});
      if(signal.aborted)return;
      display(old=>old.concat(page.reviews));advance(page.next_cursor);
    }catch(e){if(!signal.aborted)say(failure(e));}
    finally{if(pending.current===request){pending.current=null;wait(false);}}
  }
  useEffect(()=>{void load();return ()=>{pending.current?.abort();pending.current=null;};},[]);
  return <div className="lc-review-list">
    {items.map(row=><article key={row.review_id}>
      <header><time>{new Date(row.studied_at).toLocaleString()}</time>
        <b>{remote?t("{0} 分",row.score??0):t(row.result==="learned"?"已掌握":"还需复习")}</b></header>
      {row.question_snapshot&&<strong>{row.question_snapshot}</strong>}
      <p>{row.user_answer||t("未填写回答")}</p>
      {row.feedback&&<p>{row.feedback}</p>}{row.review_suggestion&&<p>{row.review_suggestion}</p>}
      {row.reference_snapshot&&<details><summary>{t("当时的参考内容")}</summary><p>{row.reference_snapshot}</p></details>}
    </article>)}
    {error&&<p role="alert">{error}</p>}
    {busy?<p>{t("加载中…")}</p>:before!==null?<button onClick={load}>{t(error?"重试":"加载更多")}</button>:
      !items.length&&<p>{t("还没有练习记录")}</p>}
  </div>;
}
