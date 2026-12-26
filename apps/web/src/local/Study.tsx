import {useEffect,useRef,useState} from "react";
import {api,post} from "../api";
import {failure,type Repository} from "./repository";
import {prioritize,repeat,type Question} from "./practice";

export function Study({space,repo,practice,configure}:{space:string;repo:Repository;practice:boolean;configure:()=>void}){
  const path="/spaces/"+encodeURIComponent(space)+"/study";
  const [queue,replace]=useState<Question[]>();
  const [answer,edit]=useState("");
  const [reference,reveal]=useState<string>();
  const [count,score]=useState(0);
  const [busy,wait]=useState(false);
  const [error,say]=useState("");
  const [version,restart]=useState(0);
  const token=useRef<{id:string;body:string}|undefined>(undefined);
  const current=queue?.[0];
  useEffect(()=>{
    const ctrl=new AbortController();
    say("");replace(undefined);edit("");reveal(undefined);score(0);
    void api<{items:Question[]}>(path,{signal:ctrl.signal}).then(({items})=>{
      if(!ctrl.signal.aborted)replace(practice?prioritize(items):items);
    }).catch(e=>{if(!ctrl.signal.aborted)say(failure(e));});
    return ()=>ctrl.abort();
  },[version,path]);
  async function run(fn:()=>Promise<void>){
    if(busy)return;
    say("");wait(true);
    try{await fn();}catch(e){say(failure(e));}finally{wait(false);}
  }
  function grade(result:"again"|"learned"){
    if(!queue||!current)return;
    void run(async()=>{
      const payload={card:current.id,version:current.version,result,answer};
      const body=JSON.stringify(payload);
      if(token.current?.body!==body)token.current={body,id:crypto.randomUUID()};
      await post(path,{...payload,key:token.current.id});
      token.current=undefined;
      const next=queue.slice(1);
      replace(practice&&result==="again"?repeat(next,current):next);
      score(n=>n+1);edit("");reveal(undefined);
    });
  }
  return <>
    <div className="lc-row"><span>已完成 {count} 次 · {practice?"自动加练":"按顺序"}</span>
      <button onClick={configure} disabled={busy}>学习设置</button></div>
    {error&&<p role="alert">{error}</p>}
    {current?<><p>本轮剩余 {queue?.length} 张{current.result==="again"?" · 上次需复习":""}</p>
      <h3>{current.title}</h3>
      <label className="lc-field">我的回答<textarea rows={5} value={answer} onChange={e=>edit(e.target.value)}
        placeholder="先回想，再对照原卡片" maxLength={4800} disabled={busy}/></label>
      {reference===undefined?<button className="lc-primary" disabled={busy} onClick={()=>void run(async()=>{
        const original=await repo.object(current.id);
        if(original.version!==current.version)throw Error("卡片已更新，请重新开始。");
        reveal(original.content||"此卡片只有标题。");
      })}>查看原卡片</button>:<><p className="lc-copy">{reference}</p>
        <div className="lc-buttons"><button disabled={busy} onClick={()=>grade("again")}>还需复习</button>
          <button disabled={busy} className="lc-primary" onClick={()=>grade("learned")}>已掌握</button></div>
        <p className="lc-muted">自评时将回答保存在本机。{practice?"选「还需复习」会在本轮再次出现。":""}</p></>}
    </>:queue?<p>{count?"本轮已完成，结果已保存在当前空间。":"请先在这个空间里保存一张卡片。"}</p>:!error&&<p>正在读取卡片…</p>}
    {((!current&&count>0)||error)&&<button onClick={()=>restart(n=>n+1)}>重新开始</button>}
  </>;
}
