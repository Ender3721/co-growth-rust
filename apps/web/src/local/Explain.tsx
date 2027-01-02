import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {post} from "../api";
import {ModelAccess,useModelAccess} from "./ModelAccess";
import {t} from "../i18n";
import {failure} from "./repository";
import type {Commit} from "./draft";
import {DraftStatus,useKeepDraft,type DraftSlot,type Questions} from "./panelDrafts";
import {useConversation} from "./useConversation";
import {definitionInput,definitionCard} from "@co-growth/contracts/explain";
export type Snippet={term:string;context:string;source?:string;prior?:string[]};
export function Explain({canUseCloud,canUseLocal,canUsePersonal,switchProvider,offline,lost,logged,space,provider,selection:incoming,commit,busy,configure,slot,reset}:{
  slot:DraftSlot<Questions>;reset:()=>void;canUseCloud:boolean;canUseLocal:boolean;canUsePersonal:boolean;switchProvider:(id:"ai.hosted"|"ai.local"|"ai.personal")=>Promise<void>;
  offline:boolean;lost:()=>void;logged:boolean;space:string;provider?:string;selection:Snippet;commit:Commit;busy:boolean;configure:()=>void
}){
  const [saved]=useState(slot.read);
  const selection=saved?.selection??incoming;
  const [join,attach]=useState(saved?.join??false);
  const flow=useConversation(selection,saved?.conversation);
  useKeepDraft(slot,flow.changed?{selection,join,conversation:flow.snapshot}:undefined);
  const {active,at,last,current,update,mode,following,appending,input,valid}=flow;
  const {include,context,addHint,hint}=active;
  const draft=current?.card,origin=current?.origin;
  const topic=following?t("原词或原问题"):mode==="question"?t("你的问题"):t("词句");
  const contextLabel=following?t("本次引文"):t("上下文");
  const fields=[topic,input.question&&t("追问内容"),input.context&&contextLabel,input.hint&&t("补充提示")].filter(Boolean).join(t("、"));
  function save(all:boolean){
    if(!all&&last>0&&!window.confirm(t("只保存这一张并丢弃其他草稿？")))return;
    commit(flow.proposal(all,join?selection.source:undefined));
  }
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
  // A changed payload must never be interactive with the preceding approval.
  useLayoutEffect(()=>{if(external&&offline)agree(false);},[external,offline]);
  useLayoutEffect(()=>{agree(false);say("");requestId.current=undefined;},[active,at,mode,provider,space,logged,selection.source,personal.editing,input.hint]);
  // Keep an explanation of a stale approval visible after refreshing the recipient.
  useLayoutEffect(()=>{agree(false);requestId.current=undefined;},[recipient?.revision]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function choose(id:"ai.hosted"|"ai.local"|"ai.personal"){
    if(switching||running||busy)return;
    change(true);say("");
    try{await switchProvider(id);}catch(e){say(t(failure(e)));}finally{change(false);}
  }
  async function request(){
    if(!available||running||switching||busy||!valid||external&&(!consent||!navigator.onLine))return;
    start(true);say("");
    controller.current=new AbortController();
    try{
      const body={provider,input:definitionInput.parse(input),key:requestId.current??=crypto.randomUUID(),allowOutbound:external&&consent,...(own?{revision:recipient?.revision}:{})};
      const result=await post<unknown>("/spaces/"+encodeURIComponent(space)+"/explain",body,{signal:controller.current.signal});
      if(controller.current.signal.aborted)return;
      flow.receive(definitionCard.parse(result),own?recipient?.endpoint:provider);requestId.current=undefined;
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
    {flow.changed&&<DraftStatus restored={!!saved} disabled={busy||switching||running} clear={reset}/>}
    {draft&&at!==undefined?<><p role="status">{t("卡片草稿 · 尚未入库")}</p>
      {last>0&&<div className="lc-rounds">
        <button disabled={busy||at===0} onClick={()=>flow.select(at-1)}>{t("上一张")}</button>
        <span aria-live="polite">{t("第 {0} 张，共 {1} 张",String(at+1),String(last+1))}</span>
        <button disabled={busy||at===last} onClick={()=>flow.select(at+1)}>{t("下一张")}</button>
      </div>}
      {origin?.startsWith("https://")?<p className="lc-muted" role="status">{t("这份草稿由 {0} 生成。",new URL(origin).hostname)}</p>:
        origin!==provider&&<p role="status">{t("这份草稿来自{0}。切换实现后内容已保留，没有重新发送。",origin==="ai.hosted"?t("云端解词"):t("本机模型"))}</p>}
      {current?.input.intent&&<p className="lc-question">{current.input.question??current.input.term}</p>}
      <label className="lc-field">{t("标题")}<input value={draft.title} maxLength={120} disabled={busy} onChange={e=>flow.edit({...draft,title:e.target.value})}/></label>
      <label className="lc-field">{current?.input.intent?t("回答"):t("解释")}<textarea value={draft.content} rows={7} maxLength={12000} disabled={busy} onChange={e=>flow.edit({...draft,content:e.target.value})}/></label>
      {at===last&&<div className="lc-buttons">
        <button onClick={flow.follow} disabled={busy||switching}>{appending?t("继续填写追问"):t("继续追问")}</button>
        {!appending&&<button disabled={busy||switching} onClick={flow.revise}>{t("修改输入")}</button>}
      </div>}
      {selection.source&&<label className="lc-choice"><input type="checkbox" checked={join} disabled={busy} onChange={e=>attach(e.target.checked)}/>{t("连接到原卡片")}</label>}
      {last>0&&<p className="lc-muted">{t("保存全部会按提问顺序连线。只保存本张会丢弃其他草稿。")}</p>}
      <div className="lc-buttons">
        {last>0&&<button disabled={busy||!flow.canSaveAll} className="lc-primary" onClick={()=>save(true)}>{t("保存并连接 {0} 张卡片",String(last+1))}</button>}
        <button disabled={busy||!draft.content.trim()} className={last===0?"lc-primary":""} onClick={()=>save(false)}>{last>0?t("只保存本张"):t("保存到当前画布")}</button>
      </div></>:<>
      {following?<p className="lc-question">{t("围绕「{0}」追问",input.term)}</p>:
        <div className="lc-ask-mode" role="group" aria-label={t("提问方式")}>
          <button aria-pressed={mode==="term"} disabled={running} onClick={()=>flow.setMode("term")}>{t("解词")}</button>
          <button aria-pressed={mode==="question"} disabled={running} onClick={()=>flow.setMode("question")}>{t("单次提问")}</button>
        </div>}
      <label className="lc-field">{following?t("追问内容"):mode==="question"?t("你的问题"):t("待解词句")}
        <textarea rows={3} value={active.text} maxLength={500} disabled={running} onChange={e=>update({text:e.target.value})}/></label>
      {active.branch?<p className="lc-muted">{t("已准备当前分支最近几轮问答，引用会增加输入用量。可编辑或取消勾选。")}</p>:
        following&&<p className="lc-muted">{t("默认只发原词或原问题和这次追问。想让模型参考上次回答，可以选取其中一段。")}</p>}
      <label className="lc-choice"><input type="checkbox" checked={include} disabled={running} onChange={e=>update({include:e.target.checked})}/>{active.branch?t("引用当前分支问答"):following?t("引用上次回答"):t("附带上下文")}</label>
      {include&&<label className="lc-field">{following?t("引文可编辑，最多 4000 字"):t("上下文")}<textarea rows={4} value={context} maxLength={4000} disabled={running} onChange={e=>update({context:e.target.value})}/></label>}
      <label className="lc-choice"><input type="checkbox" checked={addHint} disabled={running} onChange={e=>update({addHint:e.target.checked})}/>{t("附带提示")}</label>
      {addHint&&<label className="lc-field">{t("补充提示")}<input value={hint} maxLength={500} disabled={running} onChange={e=>update({hint:e.target.value})}/></label>}
      {flow.html.requested&&<p className="lc-muted" role={flow.html.tooLong?"alert":undefined}>{flow.html.tooLong?
        t("补充提示和 HTML 规则合计超过 500 字。请缩短提示或关闭 HTML 内嵌说明。"):t("本次会附加 HTML 生成规则，完整页面可在卡片中预览。")}</p>}
      {own&&<ModelAccess state={personal} disabled={busy||running||switching} selected/>}
      {external&&offline?<p className="lc-muted">{t("当前离线，已保留输入。联网后请重新确认发送，或切换为本机模型。")}</p>:cloud&&!logged?<p className="lc-muted">{t("请先在基础设置中登录。只想用解词时，可在确认页取消勾选“同步个人空间”。")}</p>:external?(cloud||recipient?<>
        <details className="lc-model-review"><summary>{t("查看本次发送内容")}</summary>
          <p><strong>{topic}</strong>{"\n"}{input.term}</p>
          {input.question&&<p><strong>{t("追问内容")}</strong>{"\n"}{input.question}</p>}
          {input.context&&<p><strong>{contextLabel}</strong>{"\n"}{input.context}</p>}
          {input.hint&&<p><strong>{t("补充提示")}</strong>{"\n"}{input.hint}</p>}
          <p className="lc-muted">{own?t("另附固定的任务指令、模型标识和身份验证所需的 API 密钥。"):t("云端会附上固定的任务指令。")}</p>
        </details>
        <label className="lc-choice"><input type="checkbox" disabled={running||!valid} checked={consent} onChange={e=>agree(e.target.checked)}/>
          {own&&recipient?t("仅这一次，把{0}直接发给 {1}。服务商可能收费。",fields,new URL(recipient.endpoint).hostname):
            t("我同意本次将{0}经 Co-Growth 云端发给第三方解词模型（默认 DeepSeek）。",fields)}
        </label>
      </>:null):<p className="lc-muted">{local?t("仅请求本机配置的模型。连接失败时可保留输入、手动切换。"):t("请先接入可用的解词实现。")}</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="lc-buttons">
        <button className="lc-primary" disabled={!valid||!available||external&&!consent||running||switching||busy} onClick={()=>void request()}>{running?t("正在生成…"):mode==="term"?t("生成解释草稿"):t("生成回答草稿")}</button>
        {running?<button onClick={()=>controller.current?.abort()}>{t("停止等待")}</button>:last>=0&&
          <button disabled={switching||busy} onClick={()=>flow.select(last)}>{t("返回草稿")}</button>}
      </div>
    </>}
  </>;
}
