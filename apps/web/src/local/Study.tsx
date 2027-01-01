import {useEffect,useRef,useState} from "react";
import {post} from "../api";
import {BookOpen,ChevronLeft,RotateCcw} from "lucide-react";
import {t} from "../i18n";
import {useBoardReading} from "./reading/useBoardReading";
import {ReadingBoard} from "./reading/ReadingBoard";
import {useProgress} from "./reading/progress";
import {failure,type Repository} from "./repository";
import {prioritize,repeat,type Question} from "./practice";

export function Study({space,repo,practice,configure,cloud}:{cloud:boolean;space:string;repo:Repository;practice:boolean;configure:()=>void}){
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
  const progress=useProgress(space,true,cloud,version);
  const [board,switchMode]=useState(false),[filter,search]=useState("");
  const enabled=progress.items?.filter(item=>item.enabled)??[];
  const reading=useBoardReading(board,progress.port,result=>{
    progress.update(result.card_id,{mastery:result.knowledge_mastery,today:true});
  });
  useEffect(()=>{
    say("");replace(undefined);edit("");reveal(undefined);score(0);
  },[version,path]);
  useEffect(()=>{
    if(!progress.items||queue!==undefined)return;
    const items=enabled.length?enabled:progress.items;
    replace(practice?prioritize(items):items);
  },[progress.items,practice,queue]);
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
  return <div className="lc-reading-shell">
    <div className="lc-reading-intro">
      <div><h3>{t("阅读式学习")}</h3><p>{t("已加入 {0} 张 · 今日已读 {1} 张",enabled.length,enabled.filter(c=>c.today).length)}</p></div>
      <button className="lc-primary" disabled={busy} aria-pressed={board} onClick={()=>switchMode(!board)}>
        {board?<ChevronLeft size={17}/>:<BookOpen size={17}/>}{t(board?"返回复习":"阅读式学习")}
      </button>
    </div>
    {progress.error&&<p role="alert">{progress.error} <button onClick={progress.reload}><RotateCcw size={14}/>{t("重试")}</button></p>}
    {progress.items&&<details className="lc-reading-selector" open={board&&!enabled.length?true:undefined}>
      <summary>{t("选择学习卡片")} · {t(cloud?"已同步的知识卡使用账号进度":"本机进度")}</summary>
      <div>
        <input type="search" aria-label={t("搜索学习卡片")} placeholder={t("搜索学习卡片")} value={filter} onChange={e=>search(e.target.value)}/>
        {progress.items.filter(item=>item.title.toLowerCase().includes(filter.trim().toLowerCase())).map(item=>
          <label key={item.id}><input type="checkbox" checked={item.enabled} disabled={progress.busy||busy}
            onChange={()=>{reading.end(item.id);void progress.toggle(item);}}/>
            {item.title}<small>{t(item.cloud?"账号":"本机")} · {item.mastery}%</small>
          </label>)}
      </div>
    </details>}
    {board&&<><small>{t("连续阅读 15 秒增加 5 点熟练度，同一张卡每天计一次。")}</small>
      <ReadingBoard cards={enabled} repo={repo} reading={reading}/></>}
    <div className="lc-reading-practice" hidden={board}>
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
    {((!current&&count>0)||error||enabled.length>0)&&<button disabled={busy} onClick={()=>{replace(undefined);restart(n=>n+1);}}>{enabled.length?t("按学习安排重新开始"):t("重新开始")}</button>}
    </div>
  </div>;
}
