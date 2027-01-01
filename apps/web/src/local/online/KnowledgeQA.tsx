import {ManageButton} from "../manage/controls";
import {useContext,useLayoutEffect,useState} from "react";
import {api,post} from "../../api";
import {ChatImageInput,ChatImagePreview,useChatImages} from "../../ChatImageInput";
import {defaultImageQuestion,validChatImage,type ChatImage} from "../../chatImages";
import {QuestionMaterials,useQuestionMaterials} from "./QuestionMaterials";
import {ChevronLeft,ChevronRight,RefreshCw,Send,Sparkles} from "lucide-react";
import {Connection,useAction,useRead,date} from "./service";
import {t} from "../../i18n";
import {Status} from "./Status";
import {Reading} from "./Reading";

type History={items:{id:string;question_preview:string;image_count:number;created_at:string}[];next_cursor:string|null};
type Models={models:{id:string;label:string}[];default_model:string};
const catalog=(q:string,offset:number,signal:AbortSignal)=>post("/online",{action:"questionCatalog",q,offset},{signal});
type Answer={images?:ChatImage[];materials_used?:string[];created_at?:string;history_created_at?:string;question:string;answer:string;model?:string;history_saved?:boolean;history_id?:string};
export function KnowledgeQA(){
  const [question,type]=useState("");
  const {device,offline,workspaceAccess:extended}=useContext(Connection)!;
  const models=useRead<Models>(extended?{action:"questionModels"}:null);
  const [chosen,choose]=useState("");
  const model=extended?chosen||models.data?.default_model:"";
  const sources=useQuestionMaterials();
  const [saved,setSaved]=useState("");
  const [changing,change]=useState(false);
  const [notice,report]=useState("");
  useLayoutEffect(()=>{
    setSaved("");report("");
    if(!extended)return;
    const ctrl=new AbortController();
    api<{model:string|null}>("/runtime/qa-consent",{signal:ctrl.signal}).then(r=>{
      if(!ctrl.signal.aborted)setSaved(r.model||"");
    }).catch(()=>{if(!ctrl.signal.aborted)report(t("无法读取同意设置，请逐次确认。"));});
    return ()=>ctrl.abort();
  },[device?.id,extended]);
  async function remember(value:string|null){
    approve(false);change(true);report("");
    try{
      const r=await post<{model:string|null}>("/runtime/qa-consent",{model:value});
      setSaved(r.model||"");
    }catch{report(t("未能更改同意设置，请重试。"));}
    finally{change(false);}
  }
  const remembered=!!model&&model===saved;
  const [approved,approve]=useState(false);

  const [pages,move]=useState<string[]>([]);
  const [selected,select]=useState("");
  const [latest,received]=useState<Answer>();
  const history=useRead<History>({action:"history",cursor:pages[pages.length-1]});
  const detail=useRead<Answer>(selected?{action:"answer",id:selected,images:extended||undefined}:null);
  const action=useAction();
  const pictures=useChatImages({disabled:action.busy||offline||!extended});
  useLayoutEffect(()=>approve(false),[device?.id,offline,model,pictures.images,sources.value,extended]);
  const valid=!!question.trim()||extended&&!!pictures.images.length;
  const canSend=valid&&!action.busy&&!pictures.busy&&!changing&&!offline&&(remembered||approved)
    &&(!extended||sources.valid)&&!(extended&&models.busy);
  const blocked=offline||action.busy||changing;
  const answer=selected?detail.data:latest;
  const next=history.data?.next_cursor;
  function ask(){
    if(!canSend||pictures.isBusy())return;
    const images=extended&&pictures.images.length?pictures.images:undefined;
    const text=question.trim()||defaultImageQuestion(images||[]);
    approve(false);
    void action.run(async send=>{
      const result=await send<Answer>({action:"ask",question:text,allowOutbound:true,
        ...(extended?{model_selected:model||undefined,materials:sources.materials,images}:{})});
      pictures.clear();sources.clear();
      received({...result,images});select("");type("");move([]);history.reload();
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
          <span>{item.question_preview}</span><small>{date(item.created_at)}{item.image_count>0?(extended?t(" · 图片"):t(" · 授权后可查看原图")):""}</small>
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
        {extended&&<label>{t("回答模型")}<select disabled={blocked||models.busy} value={model||""} onChange={e=>choose(e.target.value)}>
          {!models.data?.models.some(m=>m.id===model)&&<option value={model||""}>{t("平台默认模型")}</option>}
          {models.data?.models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
        </select></label>}
      </div>
      {extended&&<Status {...models}/>}
      {!extended&&<ManageButton to="access" className="lc-text">{t("授权后可选模型、加图片和指定卡片")}</ManageButton>}
      <form onSubmit={e=>{e.preventDefault();ask();}} className="lc-net-question">
        <textarea aria-label={t("问题")} rows={4} value={question} maxLength={8000} disabled={blocked} onPaste={extended?pictures.onPaste:undefined}
          placeholder={t("例如，我最近在研究哪些问题？")} onChange={e=>{approve(false);type(e.target.value);action.clear();}}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();ask();}}}/>
        {extended&&<div className="qa-material-row">
          <ChatImageInput compact composer={pictures} disabled={blocked}/>
          <QuestionMaterials {...sources} disabled={blocked} load={catalog}/>
        </div>}
        {!remembered&&<label className="lc-net-permission">
          <input type="checkbox" checked={approved} disabled={!valid||blocked} onChange={e=>approve(e.target.checked)}/>
          <span>{t("同意将本次问题、图片和参考资料发送给第三方模型")}</span>
        </label>}
        <div className="lc-net-bar">
          {extended&&model&&!remembered&&approved&&<button type="button" className="lc-text" disabled={blocked} onClick={()=>void remember(model)}>{t("在这台设备上记住对当前模型的同意")}</button>}
          {saved&&<span className="lc-qa-saved">{remembered?t("已同意向当前模型发送问题、图片和参考资料"):t("已记住其他模型的同意")}
            <button type="button" className="lc-text" disabled={blocked} onClick={()=>void remember(null)}>{t("撤回")}</button></span>}
          {notice&&<small role="alert">{notice}</small>}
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
