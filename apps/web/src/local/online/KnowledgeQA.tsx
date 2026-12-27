import {useContext,useLayoutEffect,useState} from "react";
import {ChevronLeft,ChevronRight,RefreshCw,Send,Sparkles} from "lucide-react";
import {Connection,useAction,useRead,date} from "./service";
import {t} from "../../i18n";
import {Status} from "./Status";
import {Reading} from "./Reading";

type History={items:{id:string;question_preview:string;image_count:number;created_at:string}[];next_cursor:string|null};
type Answer={question:string;answer:string;model?:string;history_saved?:boolean;history_id?:string};
export function KnowledgeQA(){
  const [question,type]=useState("");
  const {device,offline}=useContext(Connection)!;
  const [approved,approve]=useState(false);
  useLayoutEffect(()=>approve(false),[device?.id,offline]);
  const [pages,move]=useState<string[]>([]);
  const [selected,select]=useState("");
  const [latest,received]=useState<Answer>();
  const history=useRead<History>({action:"history",cursor:pages[pages.length-1]});
  const detail=useRead<Answer>(selected?{action:"answer",id:selected}:null);
  const action=useAction();
  const answer=selected?detail.data:latest;
  const next=history.data?.next_cursor;
  function ask(){
    if(!question.trim()||action.busy||offline||!approved)return;
    approve(false);
    void action.run(async send=>{
      const result=await send<Answer>({action:"ask",question:question.trim(),allowOutbound:true});
      received(result);select("");type("");move([]);history.reload();
    });
  }
  return <div className="lc-net-split lc-net-qa">
    <aside className="lc-net-pane">
      <div className="lc-net-bar"><h3>提问记录</h3>
        <button className="lc-icon" aria-label="刷新提问记录" disabled={history.busy} onClick={history.reload}><RefreshCw size={16}/></button></div>
      <Status {...history}/>
      <div className="lc-net-list">
        {history.data?.items.map(item=><button key={item.id} aria-pressed={item.id===(selected||latest?.history_id)}
          disabled={action.busy} onClick={()=>select(item.id)}>
          <span>{item.question_preview}</span><small>{date(item.created_at)}{item.image_count>0?" · 含图片，原图请在网页版查看":""}</small>
        </button>)}
        {history.data&&!history.data.items.length&&<p className="lc-net-note">还没有提问记录</p>}
      </div>
      {(pages.length>0||next)&&<div className="lc-net-bar">
        <button className="lc-text" disabled={!pages.length} onClick={()=>move(p=>p.slice(0,-1))}><ChevronLeft size={14}/>上一页</button>
        <button className="lc-text" disabled={!next} onClick={()=>next&&move(p=>[...p,next])}>下一页<ChevronRight size={14}/></button>
      </div>}
    </aside>
    <article className="lc-net-pane">
      <h3><Sparkles size={18}/>向我的知识库提问</h3>
      <form onSubmit={e=>{e.preventDefault();ask();}} className="lc-net-question">
        <textarea aria-label="问题" rows={4} value={question} maxLength={8000} disabled={action.busy}
          placeholder="例如，我最近在研究哪些问题？" onChange={e=>{approve(false);type(e.target.value);action.clear();}}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();ask();}}}/>
        <label className="lc-net-permission">
          <input type="checkbox" checked={approved} disabled={!question.trim()||action.busy} onChange={e=>approve(e.target.checked)}/>
          <span>{t("我同意本次把上面的问题和账号允许引用的资料发送给第三方模型。")}</span>
        </label>
        <div className="lc-net-bar">
          <small>{t("加锁卡片不会自动附带。你粘贴到问题里的内容会一起发送。")}</small>
          <button className="primary-button inline" disabled={!question.trim()||!approved||action.busy}><Send size={15}/>{action.busy?"回答中…":"提问"}</button>
        </div>
      </form>
      <Status {...action}/>
      {action.busy&&<progress aria-label="正在生成回答"/>}
      {selected&&<Status {...detail}/>}
      {answer&&<section className="lc-net-answer">
        <h3>{answer.question}</h3>
        {answer.history_saved===false&&<p role="status">这次回答尚未存入提问记录，请先复制保留。</p>}
        <Reading body={answer.answer}/>
        <small>{answer.model&&answer.model+" · "}回答由 AI 生成，请核对重要信息。</small>
      </section>}
    </article>
  </div>;
}
