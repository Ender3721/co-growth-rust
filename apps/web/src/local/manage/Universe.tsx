import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {Minus,Moon,Plus,RefreshCw,RotateCcw,Sun} from "lucide-react";
import {CardCluster3D,type ClusterView} from "../../CardCluster3D";
import type {ClusterData,ClusterPoint} from "../../cardClusterCache";
import {t,intlLocale} from "../../i18n";
import {Status,Tabs} from "./controls";
import {useManager,useRemote,useSubmit,type Spaces} from "./service";
import {useStableCopy} from "./copies";

type PlaneProps={points:ClusterPoint[];colors:Map<number,string>;choice:string;select:(id:string)=>void};
function Plane({points,colors,choice,select}:PlaneProps){
  const [z,zoom]=useState(1),[offset,move]=useState({x:0,y:0});
  const start=useRef<{x:number;y:number;left:number;top:number;id:number}|null>(null);
  const dragged=useRef(false);
  const svg=useRef<SVGSVGElement>(null);
  const [unit,setUnit]=useState(1);
  useLayoutEffect(()=>{
    const el=svg.current;
    if(!el)return;
    const measure=()=>setUnit(Math.max(.05,Math.min(el.clientWidth/1000,el.clientHeight/620)));
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  // Keep a minimum on-screen radius even when the entire viewBox fits a phone.
  const radius=(selected:boolean)=>Math.max((selected?14:9)/Math.sqrt(z),(selected?7:4.5)/(unit*z));
  return <div className="card-cluster-stage">
    <svg ref={svg} viewBox="0 0 1000 620" role="group" aria-label={t("二维聚类图")}
      onPointerDown={e=>{
        if(e.button!==0)return;
        dragged.current=false;
        start.current={x:e.clientX,y:e.clientY,left:offset.x,top:offset.y,id:e.pointerId};
      }}
      onPointerMove={e=>{
        const s=start.current,el=svg.current;
        if(!s||!el||e.pointerId!==s.id)return;
        const dx=e.clientX-s.x,dy=e.clientY-s.y;
        if(!dragged.current&&Math.hypot(dx,dy)<5)return;
        el.setPointerCapture(e.pointerId);
        dragged.current=true;
        const scale=Math.max(.05,Math.min(el.clientWidth/1000,el.clientHeight/620));
        move({x:Math.max(-460*z,Math.min(460*z,s.left+dx/scale)),y:Math.max(-280*z,Math.min(280*z,s.top+dy/scale))});
      }} onPointerUp={()=>{start.current=null;}} onPointerCancel={()=>{start.current=null;}}>
      <g transform={`translate(${500+offset.x} ${310+offset.y}) scale(${z})`}>
        {points.map(p=><circle key={p.card_id} role="button" tabIndex={points.length<160?0:-1}
          aria-label={p.title||t("未命名卡片")} aria-pressed={choice===p.card_id}
          cx={p.x*430} cy={-p.y*255} r={radius(choice===p.card_id)}
          fill={colors.get(p.cluster_id)} stroke={choice===p.card_id?"currentColor":"var(--paper,#fff)"}
          vectorEffect="non-scaling-stroke" strokeWidth={choice===p.card_id?2.5:1} onClick={()=>{if(!dragged.current)select(p.card_id);}}
          onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select(p.card_id);}}}>
          <title>{p.title} · {p.cluster_label}</title></circle>)}
      </g>
    </svg>
    <div className="card-cluster-touch-zoom">
      <button aria-label={t("缩小")} disabled={z<=.6} onClick={()=>zoom(Math.max(.6,z/1.25))}><Minus size={15}/></button>
      <button aria-label={t("放大")} disabled={z>=5} onClick={()=>zoom(Math.min(5,z*1.25))}><Plus size={15}/></button>
      <button aria-label={t("复位视角")} onClick={()=>{zoom(1);move({x:0,y:0});}}><RotateCcw size={15}/></button>
    </div>
  </div>;
}
function Details({point}:{point:ClusterPoint}){
  const [copyTo,change]=useState(false);
  const [team,choose]=useState("");
  const list=useRemote<Spaces>(copyTo?"workspaces":null);
  const eligible=list.data?.workspaces.filter(w=>w.type==="organization"&&w.role!=="viewer"&&!w.shared_personal);
  const submit=useSubmit(),copy=useStableCopy(),m=useManager();
  return <section className="mg-card">
    <div className="mg-between"><h3>{point.title}</h3><small>{point.cluster_label}</small></div>
    <p className="mg-wrap">{point.summary}</p>
    {!copyTo?<div><button onClick={()=>change(true)}>{t("复制到团队")}</button></div>:<>
      <Status {...list}/>
      {eligible&&!eligible.length&&<p>{t("没有可编辑的团队。")}</p>}
      {!!eligible?.length&&<div className="mg-row">
        <select className="mg-grow" aria-label={t("团队")} disabled={submit.busy} value={team}
          onChange={e=>{choose(e.target.value);submit.clear();}}>
          <option value="">{t("选择团队")}</option>
          {eligible.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <button disabled={!team||submit.busy||!!submit.message} onClick={()=>submit.run(async call=>{
          await copy(call,"teamCopy",team,point.card_id);m.refresh();return t("已复制到团队知识库");
        })}>{t("确认复制完整卡片")}</button>
      </div>}
      <Status {...submit}/>
    </>}
  </section>;
}
function Space({data}:{data:ClusterData}){
  const [mode,view]=useState<"2D"|"3D">("3D"),[night,switchTone]=useState(false);
  const [id,choose]=useState(""),[search,filter]=useState(""),[group,focus]=useState("");
  const camera=useRef<ClusterView>({zoom:1});
  const colors=useMemo(()=>new Map(data.clusters.map(c=>[c.id,c.color])),[data]);
  const visible=useMemo(()=>data.points.filter(p=>(!group||String(p.cluster_id)===group)&&
    (!search.trim()||(p.title+" "+p.summary).toLowerCase().includes(search.toLowerCase().trim()))),[data,group,search]);
  const choice=visible.find(v=>v.card_id===id);
  return <>
    <div className="mg-row">
      <Tabs labels={{"2D":"2D","3D":"3D"}} value={mode} change={view}/>
      <button aria-label={t("切换深浅背景")} aria-pressed={night} onClick={()=>switchTone(!night)}>
        {night?<Sun size={15}/>:<Moon size={15}/>}</button>
      <input type="search" className="mg-grow" value={search} onChange={e=>filter(e.target.value)}
        placeholder={t("搜索标题或摘要")} aria-label={t("搜索标题或摘要")}/>
      <select className="mg-grow" aria-label={t("主题")} value={group} onChange={e=>focus(e.target.value)}>
        <option value="">{t("全部主题")} · {data.points.length}</option>
        {data.clusters.map(c=><option key={c.id} value={c.id}>{c.label} · {c.count}</option>)}
      </select>
    </div>
    {visible.length?<div className="mg-universe" data-night={night}>
      {mode==="3D"?<CardCluster3D points={visible} colors={colors} onJumpToCard={choose} night={night} viewRef={camera}/>:
        <Plane points={visible} colors={colors} select={choose} choice={id}/>}
    </div>:<p>{t("没有符合条件的卡片。")}</p>}
    {!!visible.length&&<label>{t("选择卡片查看摘要")}<select value={choice?.card_id||""} onChange={e=>choose(e.target.value)}>
      <option value="">{t("可点击图上的圆点或在这里选择")}</option>
      {visible.map(p=><option key={p.card_id} value={p.card_id}>{p.title||t("未命名卡片")}</option>)}
    </select></label>}
    {choice&&<Details point={choice} key={choice.card_id}/>}
  </>;
}
export default function Universe(){
  const remote=useRemote<ClusterData&{schedule_window:string}>("cluster");
  const data=remote.data;
  return <>
    <div className="mg-between">
      <small>{t("个人空间中未锁定的知识卡")} {data&&" · "+data.clustered_card_count+" / "+data.total_card_count}</small>
      <button disabled={remote.busy} onClick={remote.reload}><RefreshCw size={15}/>{t("刷新")}</button>
    </div>
    <Status {...remote}/>
    {data&&!remote.error&&<>
      {data.points.length?<Space data={data}/>:<p>{t("暂时没有可显示的聚类。请给知识卡补上摘要，等待下一次更新。")}</p>}
      <small>{t("缺少摘要")} {data.skipped_count} · {t("等待聚类")} {data.pending_card_count??0}
        {data.generated_at&&" · "+new Date(data.generated_at).toLocaleString(intlLocale())}
        {data.schedule_window&&" · "+t("北京时间")+" "+data.schedule_window}</small>
    </>}
  </>;
}
