import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {post} from "../api";
import {t} from "../i18n";
import {failure} from "./repository";
import type {Commit} from "./draft";
import {definitionInput,definitionCard,type DefinitionCard} from "@co-growth/contracts/explain";
export type Snippet={term:string;context:string;source?:string};
export function Explain({canUseCloud,canUseLocal,switchProvider,offline,lost,logged,space,provider,selection,commit,busy,configure}:{
  canUseCloud:boolean;canUseLocal:boolean;switchProvider:(id:"ai.hosted"|"ai.local")=>Promise<void>;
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
  const cloud=provider==="ai.hosted", local=provider==="ai.local";
  const available=cloud&&logged&&!offline||local;
  // A changed payload must never be interactive with the preceding approval.
  useLayoutEffect(()=>{if(cloud&&offline)agree(false);},[cloud,offline]);
  useLayoutEffect(()=>{agree(false);say("");requestId.current=undefined;},[term,include,context,addHint,hint,provider,space,logged,selection.source]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function choose(id:"ai.hosted"|"ai.local"){
    if(switching||running||busy)return;
    change(true);say("");
    try{await switchProvider(id);}catch(e){say(failure(e));}finally{change(false);}
  }
  async function request(){
    if(!available||running||switching||!term.trim()||cloud&&!consent)return;
    start(true);say("");
    const input={term:term.trim(),...(include&&context.trim()?{context:context.trim()}:{}),...(addHint&&hint.trim()?{hint:hint.trim()}:{})};
    controller.current=new AbortController();
    try{
      const body={provider,input:definitionInput.parse(input),key:requestId.current??=crypto.randomUUID(),allowOutbound:cloud&&consent};
      const result=await post<unknown>("/spaces/"+encodeURIComponent(space)+"/explain",body,{signal:controller.current.signal});
      preview(definitionCard.parse(result));recordOrigin(provider);requestId.current=undefined;
    }catch(e){if(!controller.current.signal.aborted){
      say(failure(e));
      if(cloud&&(e as {status?:number}).status===503)lost();
    }}
    finally{start(false);agree(false);}
  }
  return <>
    <div className="lc-row"><span>{cloud?(offline?"Co-Growth 云端 · 离线":"Co-Growth 云端 · 默认 DeepSeek"):local?"本机模型 · 可离线使用":"未接入模型"}</span>
      <button onClick={configure} disabled={running||switching}>切换实现</button></div>
    {!cloud&&logged&&canUseCloud&&<button className="lc-back" disabled={running||switching||busy} onClick={()=>void choose("ai.hosted")}>使用云端解词 · DeepSeek</button>}
    {cloud&&canUseLocal&&<button className="lc-back" disabled={running||switching||busy} onClick={()=>void choose("ai.local")}>使用本机模型</button>}
    {draft?<><p>卡片草稿 · 尚未入库</p>
      {origin!==provider&&<p role="status">这份草稿来自{origin==="ai.hosted"?"云端解词":"本机模型"}。切换实现后内容已保留，没有重新发送。</p>}
      <label className="lc-field">标题<input value={draft.title} maxLength={120} onChange={e=>preview({...draft,title:e.target.value})}/></label>
      <label className="lc-field">解释<textarea value={draft.content} rows={9} maxLength={12000} onChange={e=>preview({...draft,content:e.target.value})}/></label>
      {selection.source&&<label className="lc-choice"><input type="checkbox" checked={join} onChange={e=>attach(e.target.checked)}/>连接到原卡片</label>}
      <div className="lc-buttons">
        <button disabled={busy||!draft.content.trim()} className="lc-primary" onClick={()=>commit({items:[draft],links:[],source:join?selection.source:undefined,explanation:true})}>保存到当前画布</button>
        <button disabled={busy} onClick={()=>preview(undefined)}>修改输入</button>
      </div></>:<>
      <label className="lc-field">待解词句<textarea rows={3} value={term} maxLength={500} disabled={running} onChange={e=>edit(e.target.value)}/></label>
      <label className="lc-choice"><input type="checkbox" checked={include} disabled={running} onChange={e=>includeContext(e.target.checked)}/>附带上下文</label>
      {include&&<label className="lc-field">上下文<textarea rows={4} value={context} maxLength={4000} disabled={running} onChange={e=>update(e.target.value)}/></label>}
      <label className="lc-choice"><input type="checkbox" checked={addHint} disabled={running} onChange={e=>includeHint(e.target.checked)}/>附带提示</label>
      {addHint&&<label className="lc-field">补充提示<input value={hint} maxLength={500} disabled={running} onChange={e=>prompt(e.target.value)}/></label>}
      {cloud&&offline?<p className="lc-muted">当前离线，已保留输入。联网后请重新确认发送，或切换为本机模型。</p>:cloud&&!logged?<p className="lc-muted">请先在基础设置中登录。只想用解词时，可在确认页取消勾选“同步个人空间”。</p>:cloud?<label className="lc-choice"><input type="checkbox" disabled={running} checked={consent} onChange={e=>agree(e.target.checked)}/>
        {t("我同意本次将{0}经 Co-Growth 云端发给第三方解词模型（默认 DeepSeek）。",
          [t("词句"),include&&context.trim()&&t("上下文"),addHint&&hint.trim()&&t("补充提示")].filter(Boolean).join(t("、")))}</label>:
        <p className="lc-muted">{local?"仅请求本机配置的模型。连接失败时可保留输入、手动切换。":"请先接入可用的解词实现。"}</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="lc-primary" disabled={!term.trim()||!available||cloud&&!consent||running||switching} onClick={()=>void request()}>{running?"正在解词…":"生成解释草稿"}</button>
      {running&&<button onClick={()=>controller.current?.abort()}>停止等待</button>}
    </>}
  </>;
}
