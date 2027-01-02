import {useEffect,useMemo,useRef,useState} from "react";
import {BookOpen,ChevronLeft,History,RotateCcw} from "lucide-react";
import {post} from "../api";
import {t} from "../i18n";
import {useBoardReading} from "./reading/useBoardReading";
import {ReadingBoard} from "./reading/ReadingBoard";
import {useProgress,type StudyCard} from "./reading/progress";
import {StudyHistory} from "./reading/StudyHistory";
import {due,reconcile,schedule,type Practice} from "./reading/schedule";
import {failure,type Repository} from "./repository";
import {prioritize,repeat} from "./practice";
import "./reading/studyOverview.css";

type Props={cloud:boolean;space:string;repo:Repository;practice:boolean;configure:()=>void};
export function Study(props:Props){
  return <StudySpace key={JSON.stringify([props.space,props.cloud])} {...props}/>;
}
function StudySpace({space,repo,practice,configure,cloud}:Props){
  const path="/spaces/"+encodeURIComponent(space)+"/study";
  const [session,replace]=useState<Practice>();
  const [answer,edit]=useState(""),[reference,reveal]=useState<string>();
  const [busy,wait]=useState(false),[error,say]=useState("");
  const token=useRef<{id:string;body:string}|undefined>(undefined);
  const pending=useRef<AbortController|null>(null);
  const progress=useProgress(space,true,cloud);
  const [board,switchMode]=useState(false),[filter,search]=useState("");
  const [selecting,select]=useState(false);
  const [history,inspect]=useState<StudyCard>(),[shown,expand]=useState(50),[limit,show]=useState(50);
  const [now,tick]=useState(Date.now);
  const enabled=useMemo(()=>progress.items?.filter(item=>item.enabled)??[],[progress.items]);
  const dueCards=enabled.filter(item=>due(item,now));
  const average=enabled.length?Math.round(enabled.reduce((sum,c)=>sum+c.mastery,0)/enabled.length):0;
  const matched=useMemo(()=>{
    const keyword=filter.trim().toLowerCase();
    return progress.items?.filter(item=>!keyword||item.title.toLowerCase().includes(keyword))??[];
  },[filter,progress.items]);
  const reading=useBoardReading(board,progress.port,result=>{
    progress.update(result.card_id,{mastery:result.knowledge_mastery,today:true});
  });
  const current=session?.queue[0];
  const disabled=busy||progress.busy;
  useEffect(()=>{
    const refresh=()=>tick(Date.now());
    const timer=window.setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);pending.current?.abort();};
  },[]);
  useEffect(()=>{
    if(!enabled.length){replace(undefined);switchMode(false);if(progress.items)select(true);return;}
    replace(old=>old?reconcile(old,enabled,Date.now()):old);
  },[enabled,progress.items]);
  useEffect(()=>{edit("");reveal(undefined);say("");token.current=undefined;},[current?.id,current?.version]);
  function start(mode:Practice["mode"]){
    const cards=mode==="due"?dueCards:enabled;
    if(!cards.length||disabled)return;
    select(false);replace({mode,queue:practice?prioritize(cards):cards,finished:new Set(),count:0});
  }
  function back(){
    reading.end();switchMode(false);replace(undefined);say("");tick(Date.now());
  }
  async function run(fn:(signal:AbortSignal)=>Promise<void>){
    if(disabled||pending.current)return;
    const request=pending.current=new AbortController(),{signal}=request;
    say("");wait(true);
    try{await fn(signal);}catch(e){if(!signal.aborted)say(failure(e));}
    finally{if(!signal.aborted){pending.current=null;wait(false);}}
  }
  function grade(result:"again"|"learned"){
    if(!session||!current)return;
    void run(async signal=>{
      const payload={card:current.id,version:current.version,result,answer};
      const body=JSON.stringify(payload);
      if(token.current?.body!==body)token.current={body,id:crypto.randomUUID()};
      const receipt=await post<{ok:boolean;time:number}>(path,{...payload,key:token.current.id},{signal});
      if(signal.aborted)return;
      token.current=undefined;
      const next=session.queue.slice(1);
      const finished=new Set(session.finished).add(current.id);
      const queue=practice&&result==="again"?repeat(next,current):next;
      replace({...session,queue,finished,count:session.count+1});
      progress.update(current.id,{result,time:receipt.time,attempts:(current.attempts??0)+1});
      edit("");reveal(undefined);tick(Date.now());
    });
  }
  function toggle(item:StudyCard){
    reading.end(item.id);void progress.toggle(item);
  }
  const overview=!session&&!board;
  return <div className="lc-reading-shell">
    <div className="lc-reading-intro">
      <div><h3>{t(board?"阅读式学习":session?"卡片复习":"学习概览")}</h3>
        <p>{t("已加入 {0} 张 · 今日已读 {1} 张",enabled.length,enabled.filter(c=>c.today).length)}</p></div>
      {overview?<div className="lc-study-launch">
        <button className="lc-primary" disabled={disabled||!enabled.length} onClick={()=>{select(false);switchMode(true);}}>
          <BookOpen size={17}/>{t("阅读式学习")}</button>
        <button disabled={disabled||!dueCards.length} onClick={()=>start("due")}>
          {enabled.length&&!dueCards.length?t("暂无到期卡"):t("复习到期卡 · {0} 张",dueCards.length)}</button>
        {dueCards.length<enabled.length&&<button disabled={disabled} onClick={()=>start("all")}>{t("复习全部已加入的卡")}</button>}
      </div>:<button disabled={disabled} onClick={back}><ChevronLeft size={17}/>{t("返回学习概览")}</button>}
    </div>
    {progress.error&&<p role="alert">{progress.error} <button disabled={disabled} onClick={progress.reload}><RotateCcw size={14}/>{t("重试")}</button></p>}
    {!progress.items&&!progress.error&&<p>{t("正在读取卡片…")}</p>}
    {overview&&progress.items&&<div className="lc-study-stats">
      <span>{t("学习总数")}<b>{enabled.length}</b></span><span>{t("今日待复习")}<b>{dueCards.length}</b></span>
      <span>{t("平均掌握度")}<b>{average}%</b></span>
    </div>}
    {progress.items&&<details className="lc-reading-selector" open={selecting} onToggle={e=>select(e.currentTarget.open)}>
      <summary>{t("选择学习卡片")} · {t(cloud?"已同步的知识卡使用账号进度":"本机进度")}</summary>
      <div>
        {!enabled.length&&<p>{t(progress.items.length?"请先选择想学的卡片。":"当前空间还没有可学习的卡片。")}</p>}
        <input type="search" aria-label={t("搜索学习卡片")} placeholder={t("搜索学习卡片")} value={filter}
          onChange={e=>{search(e.target.value);show(50);}}/>
        {matched.slice(0,limit).map(item=>
          <label key={item.id}><input type="checkbox" checked={item.enabled} disabled={disabled} onChange={()=>toggle(item)}/>
            {item.title}<small>{t(item.cloud?"账号":"本机")} · {item.mastery}%</small>
          </label>)}
        {matched.length>limit&&<button onClick={()=>show(n=>n+50)}>{t("加载更多")}</button>}
        {!!filter&&!matched.length&&<p>{t("没有匹配的卡片")}</p>}
      </div>
    </details>}
    {board&&<><small>{t("连续阅读 15 秒增加 5 点熟练度，同一张卡每天计一次。")}</small>
      <ReadingBoard cards={enabled} repo={repo} reading={reading}/></>}
    {overview&&<section className="lc-study-members">
      <div className="lc-row"><h3>{t("已加入学习")}</h3><button onClick={configure} disabled={disabled}>{t("学习设置")}</button></div>
      {enabled.slice(0,shown).map(item=>{
        const {last,next,attempts,local}=schedule(item);
        return <article key={item.id}>
          <div><strong>{item.title}</strong><span>{t(item.cloud?"账号":"本机")} · {t("已练习 {0} 次",attempts)}</span></div>
          <label><progress max={100} value={item.mastery}/>{item.mastery}%</label>
          <div><span>{last?t("最近练习 {0}",new Date(last).toLocaleString()):t("尚未练习")}</span>
            <span>{next>now?t("下次复习 {0}",new Date(next).toLocaleString()):t("现在可复习")}{local&&" · "+t("本机自评")}</span></div>
          <div className="lc-buttons">
            <button disabled={disabled} onClick={()=>inspect(item)}><History size={15}/>{t("历史练习")}</button>
            <button disabled={disabled} onClick={()=>toggle(item)}>{t("移出学习")}</button>
          </div>
        </article>;
      })}
      {enabled.length>shown&&<button onClick={()=>expand(n=>n+50)}>{t("加载更多")}</button>}
    </section>}
    {history&&<StudyHistory path={path} card={history} close={()=>inspect(undefined)}/>}
    {session&&<div className="lc-reading-practice">
      <div className="lc-row"><span>{t("已完成 {0} 次",session.count)} · {t(practice?"自动加练":"按顺序")}</span>
        <button onClick={configure} disabled={disabled}>{t("学习设置")}</button></div>
      {error&&<p role="alert">{error}</p>}
      {current?<><p>{t("本轮剩余 {0} 张",session.queue.length)}{current.result==="again"?" · "+t("上次需复习"):""}</p>
        <h3>{current.title}</h3>
        <label className="lc-field">{t("我的回答")}<textarea rows={5} value={answer} onChange={e=>edit(e.target.value)}
          placeholder={t("先回想，再对照原卡片")} maxLength={4800} disabled={disabled}/></label>
        {reference===undefined?<button className="lc-primary" disabled={disabled} onClick={()=>void run(async signal=>{
          const original=await repo.object(current.id,signal);
          if(signal.aborted)return;
          if(original.version!==current.version)throw Error(t("卡片已更新，请重新开始。"));
          reveal(original.content||t("此卡片只有标题。"));
        })}>{t("查看原卡片")}</button>:<><p className="lc-copy">{reference}</p>
          <div className="lc-buttons"><button disabled={disabled} onClick={()=>grade("again")}>{t("还需复习")}</button>
            <button disabled={disabled} className="lc-primary" onClick={()=>grade("learned")}>{t("已掌握")}</button></div>
          <p className="lc-muted">{t("自评保存在本机。已掌握的卡在一天后复习。")}{practice&&t("选「还需复习」会在本轮再次出现。")}</p></>}
      </>:<p>{t(session.count?"本轮已完成，结果已保存在当前空间。":"本轮已无可复习的卡片。")}</p>}
      {error&&<button disabled={disabled} onClick={()=>{back();progress.reload();}}>{t("重新加载卡片")}</button>}
    </div>}
  </div>;
}
