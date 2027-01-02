import {ManageButton} from "../manage/controls";
import {useContext,useState} from "react";
import {post} from "../../api";
import {ChatImageInput,ChatImagePreview,useChatImages} from "../../ChatImageInput";
import {defaultImageQuestion,validChatImage,type ChatImage} from "../../chatImages";
import {useQuestionConsent} from "./QuestionConsent";
import {QuestionMaterials,useQuestionMaterials} from "./QuestionMaterials";
import {ChevronLeft,ChevronRight,RefreshCw,Send,Sparkles} from "lucide-react";
import {Connection,useAction,useRead,date} from "./service";
import {t} from "../../i18n";
import {Status} from "./Status";
import {Reading} from "./Reading";

const providers=(signal:AbortSignal)=>post("/online",{action:"questionProviders"},{signal});
const permission=(agreed:boolean|undefined,signal:AbortSignal)=>post("/online",agreed===undefined?
  {action:"questionConsent"}:{action:"setQuestionConsent",agreed},{signal});
type History={items:{id:string;question_preview:string;image_count:number;created_at:string}[];next_cursor:string|null};
type Models={models:{id:string;label:string}[];default_model:string};
const catalog=(q:string,offset:number,signal:AbortSignal,background:boolean,ids?:string[])=>post("/online",{action:"questionCatalog",q,offset,background,ids},{signal});
type Answer={images?:ChatImage[];materials_used?:string[];created_at?:string;history_created_at?:string;question:string;answer:string;model?:string;history_saved?:boolean;history_id?:string};
export function KnowledgeQA(){
  const [question,type]=useState("");
  const {device,offline,workspaceAccess,onlineAccess}=useContext(Connection)!;
  const models=useRead<Models>(onlineAccess?{action:"questionModels"}:null);
  const [model,choose]=useState("");
  const sources=useQuestionMaterials(device?.account||device?.id||"",catalog,workspaceAccess);
  const consent=useQuestionConsent(!offline&&onlineAccess?device?.id??"":"",permission);
  const [pages,move]=useState<string[]>([]);
  const [selected,select]=useState("");
  const [latest,received]=useState<Answer>();
  const history=useRead<History>({action:"history",cursor:pages[pages.length-1]});
  const detail=useRead<Answer>(selected?{action:"answer",id:selected,images:true}:null);
  const action=useAction();
  const blocked=offline||!onlineAccess||action.busy;
  const pictures=useChatImages({disabled:blocked});
  const valid=!!question.trim()||!!pictures.images.length;
  const canSend=valid&&!blocked&&!pictures.busy&&!consent.busy&&sources.valid&&!models.busy;
  const answer=selected?detail.data:latest;
  const next=history.data?.next_cursor;
  function ask(){
    if(!canSend||pictures.isBusy())return;
    const images=pictures.images.length?pictures.images:undefined;
    const text=question.trim()||defaultImageQuestion(images||[]);
    consent.request(saved=>{
      void action.run(async (send,signal)=>{
        try{
          const result=await send<Answer>({action:"ask",question:text,allowOutbound:true,use_saved_consent:saved,
            model_selected:model||undefined,materials:sources.materials,images});
          pictures.clear();sources.consumed();
          received({...result,images});select("");type("");move([]);history.reload();
        }catch(error){
          if(saved&&!signal.aborted)void consent.refresh();
          throw error;
        }
      });
    });
  }
  return <div className="lc-net-split lc-net-qa">
    <aside className="lc-net-pane">
      <div className="lc-net-bar"><h3>{t("提问记录")}</h3>
        <button className="lc-icon" aria-label={t("刷新提问记录")} disabled={history.busy} onClick={history.reload}><RefreshCw size={16}/></button></div>
      <Status {...history}/>
      <div className="lc-net-list">
        {history.data?.items.map(item=><button key={item.id} aria-pressed={item.id===(selected||latest?.history_id)}
          disabled={action.busy} onClick={()=>select(item.id)}>
          <span>{item.question_preview}</span><small>{date(item.created_at)}{item.image_count>0?t(" · 图片"):""}</small>
        </button>)}
        {history.data&&!history.data.items.length&&<p className="lc-net-note">{t("还没有提问记录")}</p>}
      </div>
      {(pages.length>0||next)&&<div className="lc-net-bar">
        <button className="lc-text" disabled={!pages.length} onClick={()=>move(p=>p.slice(0,-1))}><ChevronLeft size={14}/>{t("上一页")}</button>
        <button className="lc-text" disabled={!next} onClick={()=>next&&move(p=>[...p,next])}>{t("下一页")}<ChevronRight size={14}/></button>
      </div>}
    </aside>
    <article className="lc-net-pane">
      <div className="lc-net-bar lc-qa-heading">
        <h3><Sparkles size={18}/>{t("提问")}</h3>
        <label>{t("回答模型")}<select disabled={blocked||models.busy} value={model||""} onChange={e=>choose(e.target.value)}>
          <option value="">{t("账号默认模型")}</option>
          {models.data?.models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
        </select></label>
      </div>
      <Status {...models}/>
      {!workspaceAccess&&<ManageButton to="access" className="lc-text">{t("允许参考个人空间卡片")}</ManageButton>}
      <form onSubmit={e=>{e.preventDefault();ask();}} className="lc-net-question">
        <textarea aria-label={t("问题")} rows={4} value={question} maxLength={8000} disabled={blocked} onPaste={pictures.onPaste}
          placeholder={t("例如，我最近在研究哪些问题？")} onChange={e=>{type(e.target.value);action.clear();}}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();ask();}}}/>
        <div className="qa-material-row">
          <ChatImageInput compact composer={pictures} disabled={blocked}/>
          <QuestionMaterials {...sources} disabled={blocked} load={catalog} providers={providers}/>
        </div>
        <div className="lc-net-bar">
          {consent.controls}
          <button className="primary-button inline" disabled={!canSend}><Send size={15}/>{action.busy?t("回答中…"):t("提问")}</button>
        </div>
      </form>
      <Status {...action}/>
      {action.busy&&<progress aria-label={t("正在生成回答")}/>}
      {selected&&<Status {...detail}/>}
      {answer&&<section className="lc-net-answer">
        <h3>{answer.question}</h3>
        <ChatImagePreview images={(answer.images||[]).filter(image=>validChatImage(image))}/>
        {!!answer.materials_used?.length&&<small>{t("本次参考 ·")} {answer.materials_used.join("、")}</small>}
        {answer.history_saved===false&&<p role="status">{t("这次回答尚未存入提问记录，请先复制保留。")}</p>}
        <Reading body={answer.answer}/>
        <small>{(answer.created_at||answer.history_created_at)&&date((answer.created_at||answer.history_created_at)!)+" · "}{answer.model&&answer.model+" · "}{t("回答由 AI 生成，请核对重要信息。")}</small>
      </section>}
    </article>
  </div>;
}
