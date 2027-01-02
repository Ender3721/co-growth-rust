import {useEffect,useState} from "react";
import {ArrowLeft,ArrowUpRight,ChevronLeft,ChevronRight,Clock3,Copy,Link2,MapPin,Plus,Star,Unlink} from "lucide-react";
import {t} from "../i18n";
import {CopyReference} from "../features/object-relations";
import {setObjectFavorite} from "../features/space-objects";
import type {SpaceObject} from "@co-growth/contracts/graph";
import {LinkPreview,ObjectDates} from "../features/space-objects";
import {failure,type LinkRequest,type LocalObject,type Repository,type View,type Filter,type LocalCommand,type Version} from "./repository";

const names={card:"卡片",graph:"联图",canvas:"画布",favorites:"收藏"};
const layers={card:"内容联动",graph:"结构联动",canvas:"组织联动"};
type Props={
  stars:boolean;linking:boolean;canPlace:boolean;canLocate:boolean;versions:boolean;
  space:string;spaceName:string;repo:Repository;current?:View;initial?:string;initialFilter?:Filter;onFilter?:(filter:Filter)=>void;
  back?:()=>void;
  run:(cmd:LocalCommand)=>void;locate:(view:string,node?:string)=>void;busy:boolean;
};
export function LibraryPanel({stars,linking,canPlace,canLocate,versions,space,spaceName,repo,current,initial,initialFilter,onFilter,run,locate,busy,back}:Props){
  const [filter,setFilter]=useState<Filter>(initialFilter??"card");
  const [offset,setOffset]=useState(0);
  const [list,setList]=useState<{items:SpaceObject[];more:boolean}>();
  const [key,select]=useState(initial);
  const [item,read]=useState<LocalObject>();
  const [error,setError]=useState("");
  const [request,preview]=useState<LinkRequest>();
  const [revision,refresh]=useState(0);
  const [history,showHistory]=useState<Version[]>();
  useEffect(()=>{
    if(back)return;
    const ctrl=new AbortController();
    setError("");setList(undefined);
    void repo.list(filter,offset,ctrl.signal).then(r=>{if(!ctrl.signal.aborted)setList(r);})
      .catch(e=>{if(!ctrl.signal.aborted)setError(failure(e));});
    return ()=>ctrl.abort();
  },[filter,offset,revision,repo,!!back]);
  useEffect(()=>{
    setError("");read(undefined);showHistory(undefined);preview(undefined);
    if(!key)return;
    const ctrl=new AbortController();
    void repo.object(key,ctrl.signal,canLocate).then(r=>{if(!ctrl.signal.aborted)read(r);})
      .catch(e=>{if(!ctrl.signal.aborted)setError(failure(e));});
    return ()=>ctrl.abort();
  },[key,repo,revision,canLocate]);
  async function star(o:SpaceObject){
    try{await setObjectFavorite(space,o.id,!o.favorite);refresh(n=>n+1);}
    catch(e){setError(failure(e));}
  }
  function favoriteButton(o:SpaceObject){
    if(!stars)return null;
    return <button className="lc-icon lc-star" aria-label={(o.favorite?"取消收藏":"收藏")+o.title} aria-pressed={o.favorite}
      title={o.favorite?"取消空间收藏":"加入空间收藏"} onClick={()=>void star(o)}><Star size={16} fill={o.favorite?"currentColor":"none"}/></button>;
  }
  if(request&&linking)return <LinkPreview initial={request} repo={repo} spaceName={spaceName} run={run} busy={busy} close={()=>preview(undefined)}/>;
  if(key)return <>
    <button className="lc-back" onClick={back??(()=>select(undefined))}><ArrowLeft size={15}/>{back?"返回项目列表":"全部对象"}</button>
    {error&&<p role="alert">{error}</p>}
    {item&&<>
      <div className="lc-detail-title"><h3>{item.title}</h3>{favoriteButton(item)}<CopyReference compact
        owner={{kind:item.kind,id:item.id,teamId:space,library:true}} title={item.title}/></div>
      <p className="lc-muted">{names[item.kind]} · v{item.version} · {spaceName}</p>
      <ObjectDates object={item}/>
      {!!item.successors?.length&&<>
        <h4>{t("联图去向")}</h4>
        {item.successors.map(next=><div className="lc-row" key={next.id}>
          <button className="lc-main" onClick={()=>select(next.id)}>
            <span>{next.title}<small>{t("由 v{0} 生成",next.sourceVersion)}</small></span><ChevronRight size={15}/>
          </button>
        </div>)}
      </>}
      {item.content&&<p className="lc-copy">{item.content}</p>}
      {item.members&&<div className="lc-members">{item.members.map(m=><button key={m.id} onClick={()=>select(m.card)}>{m.title}</button>)}</div>}
      <div className="lc-buttons">
        {canPlace&&(["canvas"].includes(item.kind)||current)&&(linking?[false,true]:[true]).map(independent=>
          <button key={String(independent)} className={independent?"":"lc-primary"} disabled={busy}
            onClick={()=>run({action:"place",object:item.id,view:current?.id||"",version:current?.version||0,independent})}>
            {independent?<Copy size={15}/>:<Plus size={16}/>}
            {item.kind==="canvas"?(independent?"派生画布":item.linked?"联动打开":"打开副本"):(independent?"独立放入":item.linked?"联动放入当前画布":"放入副本")}
          </button>)}
      </div>
      {linking&&<><div className="lc-heading"><h4>{layers[item.kind]}</h4><span>{item.linked?"已开启":"已关闭"} · {item.locations} 个位置</span></div>
      <div className="lc-buttons">
        {item.linked&&item.locations>0&&<button disabled={busy} onClick={()=>preview({mode:"all",object:item.id})}><Unlink size={14}/>关闭全部联动</button>}
        <button disabled={busy} onClick={()=>preview({mode:"link",object:item.id})}><Link2 size={14}/>查看并联动</button>
      </div></>}
      {canLocate&&item.kind==="card"&&(item.positions.length>0||!!item.targets?.length)&&<h4>{t("画布来源与位置")}</h4>}
      {canLocate&&item.targets?.filter(target=>target.kind==="canvas"&&!item.positions.some(p=>
        p.canvasId===target.id&&(!target.node||p.nodeIds.includes(target.node)))).map(target=>
        <div className="lc-row" key={target.id+"-"+(target.node??"")}>
          <button className="lc-main" onClick={()=>locate(target.id,target.node)}><MapPin size={15}/><span>{target.title}</span><ArrowUpRight size={14}/></button>
        </div>)}
      {canLocate&&item.positions.map((p,i)=><div className="lc-row" key={p.canvasId+p.placement}>
        <button className="lc-main" onClick={()=>locate(p.canvasId,p.nodeIds[0])}><MapPin size={15}/><span>{p.title} · 位置 {i+1}</span><ArrowUpRight size={14}/></button>
        {linking&&<button disabled={busy} onClick={()=>preview({mode:"one",object:item.id,view:p.canvasId,placement:p.placement})}>仅此处独立</button>}
      </div>)}
      {!item.locations&&!item.targets?.length&&!item.successors?.length&&<p>当前没有放置位置。取消收藏不会删除内容。</p>}
      {(versions||item.origins.length>0)&&<h4>{versions?"来源与历史":"来源"}</h4>}
      <div className="lc-buttons">{item.origins.map(o=><button key={o.id} onClick={()=>select(o.id)}>来源 · v{o.version}</button>)}
        {versions&&<button onClick={()=>history?showHistory(undefined):void repo.history(item.id).then(showHistory).catch(e=>setError(failure(e)))}><Clock3 size={14}/>版本记录</button>}
      </div>
      {versions&&history?.map(v=><div className="lc-row" key={v.version}><span>v{v.version} · {new Date(v.saved).toLocaleString()}</span>
        <button disabled={busy} onClick={()=>run({action:"restore",object:item.id,version:v.version})}>另存副本</button></div>)}
      {!item.locations&&<button className="lc-danger" disabled={busy} onClick={()=>{
        if(confirm("从对象库移除「"+item.title+"」？如果还有其他对象使用它，操作将被阻止。"))run({action:"archive",object:item.id,version:item.version});
      }}>归档此对象</button>}
    </>}
  </>;
  return <>
    <nav className="lc-switch">{(["card","graph","canvas","favorites"] as const).filter(id=>stars||id!=="favorites").map(id=>
      <button key={id} aria-pressed={filter===id} onClick={()=>{setFilter(id);onFilter?.(id);setOffset(0);}}>{names[id]}</button>)}</nav>
    {error&&<p role="alert">{error}</p>}
    {list&&!list.items.length&&<div className="lc-empty">{filter==="favorites"?"点击对象旁的星标，可在这里快速找到它。":"保存画布后，"+names[filter]+"会自动出现在这里。"}</div>}
    {list?.items.map(o=><div key={o.id} className="lc-row"><button className="lc-main" onClick={()=>select(o.id)}>
      <span>{o.title}<small>{names[o.kind]} · {o.locations} 个位置 · v{o.version}</small></span><ChevronRight size={15}/></button>{favoriteButton(o)}</div>)}
    {(!!offset||list?.more)&&<div className="lc-buttons"><button disabled={!offset} onClick={()=>setOffset(offset-100)}><ChevronLeft size={15}/>上一页</button>
      <button disabled={!list?.more} onClick={()=>setOffset(offset+100)}>下一页<ChevronRight size={15}/></button></div>}
  </>;
}
