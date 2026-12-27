import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {post} from "../api";
import {ModelAccess,useModelAccess} from "./ModelAccess";
import {t} from "../i18n";
import {failure} from "./repository";
import type {Commit} from "./draft";
import {definitionInput,definitionCard,type DefinitionCard} from "@co-growth/contracts/explain";
export type Snippet={term:string;context:string;source?:string};
export function Explain({canUseCloud,canUseLocal,canUsePersonal,switchProvider,offline,lost,logged,space,provider,selection,commit,busy,configure}:{
  canUseCloud:boolean;canUseLocal:boolean;canUsePersonal:boolean;switchProvider:(id:"ai.hosted"|"ai.local"|"ai.personal")=>Promise<void>;
  offline:boolean;lost:()=>void;logged:boolean;space:string;provider?:string;selection:Snippet;commit:Commit;busy:boolean;configure:()=>void
}){
  const [term,edit]=useState(selection.term);
  const [hint,prompt]=useState("");
  const [context,update]=useState(selection.context);
  const [include,includeContext]=useState(false);
  const [addHint,includeHint]=useState(false);
  const [join,attach]=useState(false);
  const [draft,preview]=useState<DefinitionCard>();
  const [origin,recordOrigin]=useState<string>();
  const [consent,agree]=useState(false);
  const [error,say]=useState("");
  const [running,start]=useState(false);
  const [switching,change]=useState(false);
  const requestId=useRef<string | undefined>(undefined);
  const controller=useRef<AbortController | undefined>(undefined);
  const cloud=provider==="ai.hosted", local=provider==="ai.local", own=provider==="ai.personal";
  const personal=useModelAccess(own);
  const recipient=personal.ready, external=own||cloud;
  const available=local||!offline&&(cloud&&logged||own&&!!recipient);
  const input={term:term.trim(),...(include&&context.trim()?{context:context.trim()}:{}),...(addHint&&hint.trim()?{hint:hint.trim()}:{})};
  // A changed payload must never be interactive with the preceding approval.
  useLayoutEffect(()=>{if(external&&offline)agree(false);},[external,offline]);
  useLayoutEffect(()=>{agree(false);say("");requestId.current=undefined;},[term,include,context,addHint,hint,provider,space,logged,selection.source,personal.editing]);
  // Keep an explanation of a stale approval visible after refreshing the recipient.
  useLayoutEffect(()=>{agree(false);requestId.current=undefined;},[recipient?.revision]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function choose(id:"ai.hosted"|"ai.local"|"ai.personal"){
    if(switching||running||busy)return;
    change(true);say("");
    try{await switchProvider(id);}catch(e){say(t(failure(e)));}finally{change(false);}
  }
  async function request(){
    if(!available||running||switching||!term.trim()||external&&(!consent||!navigator.onLine))return;
    start(true);say("");
    controller.current=new AbortController();
    try{
      const body={provider,input:definitionInput.parse(input),key:requestId.current??=crypto.randomUUID(),allowOutbound:external&&consent,...(own?{revision:recipient?.revision}:{})};
      const result=await post<unknown>("/spaces/"+encodeURIComponent(space)+"/explain",body,{signal:controller.current.signal});
      if(controller.current.signal.aborted)return;
      preview(definitionCard.parse(result));recordOrigin(own?recipient?.endpoint:provider);requestId.current=undefined;
    }catch(e){if(!controller.current.signal.aborted){
      const status=(e as {status?:number}).status;
      if(cloud&&status===503)lost();
      if(own&&status===409)await personal.call();
      say(t(failure(e)));
    }}
    finally{start(false);agree(false);}
  }
  return <>
    <div className="lc-row"><span>{own?t("自己的 API"):cloud?(offline?t("Co-Growth 云端 · 离线"):t("Co-Growth 云端 · 默认 DeepSeek")):local?t("本机模型 · 可离线使用"):t("未接入模型")}</span>
      <button onClick={configure} disabled={running||switching}>{t("切换实现")}</button></div>
    {!cloud&&logged&&canUseCloud&&<button className="lc-back" disabled={running||switching||busy} onClick={()=>void choose("ai.hosted")}>{t("使用云端解词 · DeepSeek")}</button>}
    {!own&&canUsePersonal&&<button className="lc-back" disabled={running||switching||busy} onClick={()=>void choose("ai.personal")}>{t("使用自己的 API")}</button>}
    {!local&&canUseLocal&&<button className="lc-back" disabled={running||switching||busy} onClick={()=>void choose("ai.local")}>{t("使用本机模型")}</button>}
    {draft?<><p>{t("卡片草稿 · 尚未入库")}</p>
      {origin?.startsWith("https://")?<p className="lc-muted" role="status">{t("这份草稿由 {0} 生成。",new URL(origin).hostname)}</p>:
        origin!==provider&&<p role="status">{t("这份草稿来自{0}。切换实现后内容已保留，没有重新发送。",origin==="ai.hosted"?t("云端解词"):t("本机模型"))}</p>}
      <label className="lc-field">{t("标题")}<input value={draft.title} maxLength={120} onChange={e=>preview({...draft,title:e.target.value})}/></label>
      <label className="lc-field">{t("解释")}<textarea value={draft.content} rows={9} maxLength={12000} onChange={e=>preview({...draft,content:e.target.value})}/></label>
      {selection.source&&<label className="lc-choice"><input type="checkbox" checked={join} onChange={e=>attach(e.target.checked)}/>{t("连接到原卡片")}</label>}
      <div className="lc-buttons">
        <button disabled={busy||!draft.content.trim()} className="lc-primary" onClick={()=>commit({items:[draft],links:[],source:join?selection.source:undefined,explanation:true})}>{t("保存到当前画布")}</button>
        <button disabled={busy} onClick={()=>preview(undefined)}>{t("修改输入")}</button>
      </div></>:<>
      <label className="lc-field">{t("待解词句")}<textarea rows={3} value={term} maxLength={500} disabled={running} onChange={e=>edit(e.target.value)}/></label>
      <label className="lc-choice"><input type="checkbox" checked={include} disabled={running} onChange={e=>includeContext(e.target.checked)}/>{t("附带上下文")}</label>
      {include&&<label className="lc-field">{t("上下文")}<textarea rows={4} value={context} maxLength={4000} disabled={running} onChange={e=>update(e.target.value)}/></label>}
      <label className="lc-choice"><input type="checkbox" checked={addHint} disabled={running} onChange={e=>includeHint(e.target.checked)}/>{t("附带提示")}</label>
      {addHint&&<label className="lc-field">{t("补充提示")}<input value={hint} maxLength={500} disabled={running} onChange={e=>prompt(e.target.value)}/></label>}
      {own&&<ModelAccess state={personal} disabled={busy||running||switching} selected/>}
      {external&&offline?<p className="lc-muted">{t("当前离线，已保留输入。联网后请重新确认发送，或切换为本机模型。")}</p>:cloud&&!logged?<p className="lc-muted">{t("请先在基础设置中登录。只想用解词时，可在确认页取消勾选“同步个人空间”。")}</p>:own?(recipient&&<>
        <details className="lc-model-review"><summary>{t("查看本次发送内容")}</summary>
          <p><strong>{t("词句")}</strong>{"\n"}{input.term}</p>
          {input.context&&<p><strong>{t("上下文")}</strong>{"\n"}{input.context}</p>}
          {input.hint&&<p><strong>{t("补充提示")}</strong>{"\n"}{input.hint}</p>}
          <p className="lc-muted">{t("另附固定的解词指令、模型标识和身份验证所需的 API 密钥。")}</p>
        </details>
        <label className="lc-choice"><input type="checkbox" disabled={running||!input.term} checked={consent} onChange={e=>agree(e.target.checked)}/>
          {t("仅这一次，把{0}直接发给 {1}。服务商可能收费。",[t("词句"),input.context&&t("上下文"),input.hint&&t("补充提示")].filter(Boolean).join(t("、")),new URL(recipient.endpoint).hostname)}
        </label>
      </>):cloud?<label className="lc-choice"><input type="checkbox" disabled={running} checked={consent} onChange={e=>agree(e.target.checked)}/>
        {t("我同意本次将{0}经 Co-Growth 云端发给第三方解词模型（默认 DeepSeek）。",
          [t("词句"),include&&context.trim()&&t("上下文"),addHint&&hint.trim()&&t("补充提示")].filter(Boolean).join(t("、")))}</label>:
        <p className="lc-muted">{local?t("仅请求本机配置的模型。连接失败时可保留输入、手动切换。"):t("请先接入可用的解词实现。")}</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="lc-primary" disabled={!term.trim()||!available||external&&!consent||running||switching} onClick={()=>void request()}>{running?t("正在解词…"):t("生成解释草稿")}</button>
      {running&&<button onClick={()=>controller.current?.abort()}>{t("停止等待")}</button>}
    </>}
  </>;
}
