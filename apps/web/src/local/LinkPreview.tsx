import {useEffect,useState} from "react";
import {ArrowLeft,Check} from "lucide-react";
import {failure,type LocalCommand,type LinkRequest,type Preview,type Repository} from "./repository";

export function LinkPreview({initial,repo,close,run,busy,spaceName}:{
  initial:LinkRequest;repo:Repository;close:()=>void;run:(cmd:LocalCommand)=>void;busy:boolean;spaceName:string;
}) {
  const [request,change]=useState(initial);
  const [result,setResult]=useState<{request:LinkRequest;value:Preview}>();
  const [error,setError]=useState("");
  useEffect(()=>{
    const ctrl=new AbortController();
    setError("");
    void repo.preview(request,ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setResult({request,value});})
      .catch(e=>{if(!ctrl.signal.aborted)setError(failure(e));});
    return ()=>ctrl.abort();
  },[repo,request]);
  const values=result?.value;
  const linking=request.mode==="link";
  return <section className="lc-preview">
    <button className="lc-back" onClick={close} disabled={busy}><ArrowLeft size={15}/>返回详情</button>
    <h3>{linking?"重新联动":request.mode==="one"?"仅此处独立":"关闭全部联动"}</h3>
    {error&&<p role="alert">{error}</p>}
    {values&&<>
      <p>{spaceName} · 将影响 {values.count} 个位置。{linking?"选定基准后，所选位置将使用同一个版本。原副本和历史都会保留。":"每个位置会获得独立副本，原对象和收藏会保留。"}</p>
      {values.choices.map((c,i)=><article key={c.id}>
        <header><strong>{c.title} · v{c.version}</strong><small>{i===0?"原对象":c.reason==="closed"?"上次分出":"独立变体"}</small></header>
        <p className="lc-copy">{c.summary||"暂无正文"}</p>
        {linking&&c.different&&<span className="lc-diff">与基准有差异 {c.changes.slice(0,10).join("、")}</span>}
        <p>{c.positions.map(p=>p.title).join("、")||"没有使用位置"}</p>
        {linking&&<div className="lc-buttons">
          <label><input type="radio" name="base" checked={values.base===c.id}
            onChange={()=>change({...request,base:c.id})}/>用作基准</label>
          {i!==0&&c.reason!=="closed"&&<label><input type="checkbox" checked={c.selected}
            onChange={e=>change({...request,include:e.target.checked?[...(request.include||[]),c.id]:(request.include||[]).filter(x=>x!==c.id)})}/>加入联动</label>}
        </div>}
      </article>)}
      <footer className="lc-buttons"><button className="lc-primary" disabled={busy||result?.request!==request||!!error}
        onClick={()=>run({action:"link",request,token:values.token})}><Check size={15}/>确认{linking?"联动":"独立"}</button>
        <button onClick={close}>取消</button>
      </footer>
    </>}
  </section>;
}
