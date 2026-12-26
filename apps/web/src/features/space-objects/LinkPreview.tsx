import {useEffect,useState} from "react";
import {ArrowLeft,Check} from "lucide-react";
import type {LinkRequest,LinkPreview as Preview,ObjectCommand} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
type Repository={preview:(r:LinkRequest,signal:AbortSignal)=>Promise<Preview>};

export function LinkPreview({initial,repo,close,run,busy,spaceName}:{
  initial:LinkRequest;repo:Repository;close:()=>void;run:(cmd:Extract<ObjectCommand,{action:"link"}>)=>void;busy:boolean;spaceName:string;
}) {
  const [request,change]=useState(initial);
  const [result,setResult]=useState<{request:LinkRequest;value:Preview}>();
  const [error,setError]=useState("");
  useEffect(()=>{
    const ctrl=new AbortController();
    setError("");
    void repo.preview(request,ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setResult({request,value});})
      .catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error ? e.message:t("预览失败"));});
    return ()=>ctrl.abort();
  },[repo,request]);
  const values=result?.value;
  const linking=request.mode==="link";
  return <section className="lc-preview" aria-live="polite">
    <button type="button" className="lc-back" onClick={close} disabled={busy}><ArrowLeft size={15}/>{t("返回详情")}</button>
    <h3>{linking?t("重新联动"):request.mode==="one"?t("仅此处独立"):t("关闭全部联动")}</h3>
    {error&&<p role="alert">{error}</p>}
    {!error&&result?.request!==request&&<p>{t("正在核对版本和位置…")}</p>}
    {values&&<>
      <p>{spaceName} · {t("将影响 {0} 个位置。",values.count)} {linking?t("选定基准后，所选位置将使用同一个版本。原副本和历史都会保留。"):t("每个位置会获得独立副本，原对象和收藏会保留。")}</p>
      {values.choices.map((c,i)=><article key={c.id}>
        <header><strong>{c.title} · v{c.version}</strong><small>{i===0?t("原对象"):c.reason==="closed"?t("上次分出"):t("独立变体")}</small></header>
        <p className="lc-copy">{c.summary||t("暂无正文")}</p>
        {linking&&c.different&&<span className="lc-diff">{t("与基准有差异")} {c.changes.slice(0,10).map(v=>t(v)).join(t("、"))}</span>}
        <p>{c.positions.map(p=>p.title).join(t("、"))||t("没有使用位置")}</p>
        {linking&&<div className="lc-buttons">
          <label><input type="radio" name="base" checked={values.base===c.id}
            onChange={()=>change({...request,base:c.id})}/>{t("用作基准")}</label>
          {i!==0&&c.reason!=="closed"&&<label><input type="checkbox" checked={c.selected}
            onChange={e=>change({...request,include:e.target.checked?[...(request.include||[]),c.id]:(request.include||[]).filter(x=>x!==c.id)})}/>{t("加入联动")}</label>}
        </div>}
      </article>)}
      <footer className="lc-buttons"><button type="button" className="lc-primary" disabled={busy||result?.request!==request||!!error}
        onClick={()=>run({action:"link",request,token:values.token})}><Check size={15}/>{linking?t("确认联动"):t("确认独立")}</button>
        <button type="button" onClick={close}>{t("取消")}</button>
      </footer>
    </>}
  </section>;
}
