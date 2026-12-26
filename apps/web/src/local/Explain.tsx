import {useEffect,useRef,useState} from "react";
import {post} from "../api";
import {failure} from "./repository";
import type {Commit} from "./draft";
import {definitionInput,definitionCard,type DefinitionCard} from "@co-growth/contracts/explain";
export type Snippet={term:string;context:string;source?:string};
export function Explain({space,provider,selection,commit,busy,configure}:{
  space:string;provider?:string;selection:Snippet;commit:Commit;busy:boolean;configure:()=>void
}){
  const [term,edit]=useState(selection.term);
  const [hint,prompt]=useState("");
  const [context,update]=useState(selection.context);
  const [include,includeContext]=useState(false);
  const [addHint,includeHint]=useState(false);
  const [join,attach]=useState(false);
  const [draft,preview]=useState<DefinitionCard>();
  const [consent,agree]=useState(false);
  const [error,say]=useState("");
  const [running,start]=useState(false);
  const requestId=useRef<string | undefined>(undefined);
  const controller=useRef<AbortController | undefined>(undefined);
  const cloud=provider==="ai.hosted";
  useEffect(()=>{agree(false);say("");requestId.current=undefined;},[term,include,context,addHint,hint,provider]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function request(){
    if(!provider||running||!term.trim()||cloud&&!consent)return;
    start(true);say("");
    const input={term:term.trim(),...(include&&context.trim()?{context:context.trim()}:{}),...(addHint&&hint.trim()?{hint:hint.trim()}:{})};
    controller.current=new AbortController();
    try{
      const body={provider,input:definitionInput.parse(input),key:requestId.current??=crypto.randomUUID(),allowOutbound:cloud&&consent};
      const result=await post<unknown>("/spaces/"+encodeURIComponent(space)+"/explain",body,{signal:controller.current.signal});
      preview(definitionCard.parse(result));requestId.current=undefined;
    }catch(e){if(!controller.current.signal.aborted)say(failure(e));}
    finally{start(false);agree(false);}
  }
  return <>
    <div className="lc-row"><span>{cloud?"Co-Growth 云端 · 默认 DeepSeek":provider?"本机模型 · 离线":"未接入模型"}</span>
      <button onClick={configure} disabled={running}>切换实现</button></div>
    {draft?<><p>卡片草稿 · 尚未入库</p>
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
      {cloud?<label className="lc-choice"><input type="checkbox" disabled={running} checked={consent} onChange={e=>agree(e.target.checked)}/>
        允许本次将词句{include&&context.trim()?"、上下文":""}{addHint&&hint.trim()?"、提示":""}发送到 Co-Growth 云端和解词模型</label>:
        <p className="lc-muted">仅请求本机配置的模型。连接失败时可保留输入、手动切换。</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="lc-primary" disabled={!term.trim()||!provider||cloud&&!consent||running} onClick={()=>void request()}>{running?"正在解词…":"生成解释草稿"}</button>
      {running&&<button onClick={()=>controller.current?.abort()}>停止等待</button>}
    </>}
  </>;
}
