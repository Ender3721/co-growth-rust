import {useEffect,useMemo,useRef,useState} from "react";
import {ChevronRight,Star} from "lucide-react";
import {type ObjectKind,type SpaceObject,type SpaceObjectDetail,type LinkRequest,type ObjectCommand} from "@co-growth/contracts/graph";
import {CopyReference,objectLabel,openReference} from "../object-relations";
import {UI} from "../presentation";
import {t} from "../../i18n";
import {LinkPreview} from "./LinkPreview";
import {hostedLibrary,listSpaceObjects,readSpaceObject,type Favorites} from "./repository";
import {ObjectDates} from "./ObjectDates";
import "./objects.css";

type Actions={id:string;kind:ObjectKind;title:string;teamId:string;favorites:Favorites;editable:boolean;favorite?:boolean};
export function ObjectActions({id,kind,title,teamId,favorites,editable,favorite=favorites.ids.has(id)}:Actions) {
  const label=favorite?t("取消空间收藏"):t("加入空间收藏");
  return <span className="space-actions">
    <CopyReference compact owner={{kind,id,teamId,library:true}} title={title}/>
    {editable && <UI.Button type="button" className="icon-button" aria-pressed={favorite} aria-label={label} title={label}
      disabled={!favorites.ready || !!favorites.pending} onClick={()=>void favorites.toggle(id,favorite)}>
      <Star size={16} fill={favorite?"currentColor":"none"}/>
    </UI.Button>}
  </span>;
}

type Props={enabled?:(key:string)=>boolean;prepare?:()=>Promise<number>;teamId:string;canvasId:string;editable:boolean;favorites:Favorites;locate:(ids:string[])=>void;close:()=>void};
export function ObjectLibrary({teamId,canvasId,editable,favorites,locate,close,prepare,enabled=()=>true}:Props) {
  const stars=enabled("favorites"),reuse=enabled("object.reuse"),links=enabled("object.links"),versions=enabled("object.history");
  const repo=useMemo(()=>hostedLibrary(teamId),[teamId]);
  const [busy,pending]=useState(false);
  const [request,preview]=useState<LinkRequest>();
  const [history,show]=useState<{title:string;version:number;saved:number}[]>();
  const [revision,refresh]=useState(0);
  const mounted=useRef(true),lock=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [filter,setFilter]=useState<ObjectKind|"favorites">(stars?"favorites":"card");
  const [offset,setOffset]=useState(0);
  const [page,setPage]=useState<{items:SpaceObject[];more:boolean}>();
  const [chosen,choose]=useState<string>();
  const [detail,setDetail]=useState<SpaceObjectDetail>();
  const [error,setError]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    setError("");setPage(undefined);
    void listSpaceObjects(teamId,offset,filter,controller.signal).then(result=>{
      if(!controller.signal.aborted) setPage(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(t("暂时无法读取空间对象"));});
    return ()=>controller.abort();
  },[teamId,offset,filter,favorites.revision,revision]);
  useEffect(()=>{
    setDetail(undefined);show(undefined);preview(undefined);
    if(!chosen)return;
    const controller=new AbortController();
    void readSpaceObject(teamId,chosen,controller.signal).then(result=>{
      if(!controller.signal.aborted)setDetail(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(t("无法打开引用"));});
    return ()=>controller.abort();
  },[chosen,teamId,favorites.revision,revision]);
  const run=async (action:Exclude<ObjectCommand,{action:"preview"}>|{action:"history";object:string}|{action:"preview";request:LinkRequest})=>{
    if(!prepare||lock.current)return;
    lock.current=true;pending(true);setError("");
    try {
      if(action.action==="history") {
        const values=await repo.history(action.object,new AbortController().signal);
        if(mounted.current)show(values);
        return;
      }
      const version=await prepare();
      if(!mounted.current)return;
      if(action.action==="preview"){preview(action.request);return;}
      const result=await repo.write(action.action==="place"?{...action,version}:action);
      if(!mounted.current)return;
      preview(undefined);
      if(result.view||result.changed?.includes(canvasId)) {
        close();
        openReference({kind:"canvas",id:result.view??canvasId,teamId,nodeId:result.node});
      } else {
        if(action.action==="restore"){setOffset(0);setFilter(detail?.kind??"card");choose(result.object);}
        refresh(v=>v+1);
      }
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:t("操作未完成"));}
    finally{lock.current=false;if(mounted.current)pending(false);}
  };
  if(request&&links)return <div className="space-library">
    {error&&<UI.Note role="alert">{error}</UI.Note>}
    <LinkPreview initial={request} repo={repo} run={cmd=>void run(cmd)} spaceName={t("当前空间")+" · "+teamId.slice(-6)}
      close={()=>{setError("");preview(undefined);}} busy={busy}/>
  </div>;
  return <div className="space-library">
    <nav aria-label={t("空间对象")}>{(["favorites","card","graph","canvas"] as const).filter(k=>stars||k!=="favorites").map(key=>
      <UI.Button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);setOffset(0);choose(undefined);}}>
        {key==="favorites"?t("空间收藏"):objectLabel(key)}</UI.Button>)}</nav>
    {error && <UI.Note role="alert">{error}</UI.Note>}
    {!error && !page && <UI.Note>{t("正在读取…")}</UI.Note>}
    {page && !page.items.length && <UI.Note as="p">{filter==="favorites"?t("点星标，把卡片、联图或画布加入本空间的收藏。"):t("暂无已登记的对象")}</UI.Note>}
    <ul>{page?.items.map(item=><li key={item.id}>
      <div className="space-row">
        <UI.Button type="button" aria-expanded={chosen===item.id} onClick={()=>choose(chosen===item.id?undefined:item.id)}>
          <ChevronRight size={15}/><span>{item.title||objectLabel(item.kind)}</span>
          <UI.Note>{objectLabel(item.kind)} · v{item.version}</UI.Note>
        </UI.Button>
        <ObjectActions {...item} favorites={favorites} editable={editable&&stars}/>
      </div>
      {chosen===item.id && detail?.id===item.id && <div className="space-detail">
        <ObjectDates object={detail}/>
        {detail.content && <UI.Body>{detail.content}</UI.Body>}
        {detail.origins.map(o=><UI.Button type="button" key={o.id} onClick={()=>{close();openReference({kind:item.kind,id:o.id,teamId,library:true});}}>
          {t("查看来源")} · v{o.version}</UI.Button>)}
        {!detail.positions.length && <UI.Note>{t("已入库，当前没有放置位置")}</UI.Note>}
        {detail.members && <UI.Note as="p">{detail.members.map(n=>n.title||t("未命名卡片")).join("、")}</UI.Note>}
        {prepare&&editable&&<>
          <UI.Note as="p">{item.kind==="graph"?t("结构联动"):item.kind==="canvas"?t("组织联动"):t("内容联动")}
            {" · "}{item.linked?t("已开启"):t("已独立")} · {t("{0} 个位置",item.locations)}</UI.Note>
          <div className="space-operations">
            {reuse&&links&&<UI.Button disabled={busy} type="button" onClick={()=>void run({action:"place",view:canvasId,version:0,object:item.id,independent:false})}>
              {item.kind==="canvas"?t("新建画布位置"):item.linked?t("放到当前画布"):t("放置独立副本")}</UI.Button>}
            {reuse&&(!links||item.linked)&&<UI.Button type="button" disabled={busy} onClick={()=>void run({action:"place",view:canvasId,version:0,object:item.id,independent:true})}>{t("派生副本")}</UI.Button>}
            {links&&<UI.Button type="button" disabled={busy} onClick={()=>void run({action:"preview",request:{object:item.id,mode:"link"}})}>{t("查看并联动")}</UI.Button>}
            {links&&item.linked&&item.locations>0&&<UI.Button disabled={busy} type="button" onClick={()=>void run({action:"preview",request:{object:item.id,mode:"all"}})}>{t("关闭全部联动")}</UI.Button>}
            {versions&&<UI.Button type="button" disabled={busy} onClick={()=>history?show(undefined):void run({action:"history",object:item.id})}>{t("历史版本")}</UI.Button>}
          </div>
          {versions&&history?.map(v=><UI.Button type="button" key={v.version} disabled={busy} onClick={()=>void run({action:"restore",object:item.id,version:v.version})}>
            {t("另存副本")} · v{v.version} · {new Date(v.saved).toLocaleString()}</UI.Button>)}
          {versions&&history?.length===0&&<UI.Note>{t("还没有历史版本")}</UI.Note>}
        </>}
        {detail.positions.map(p=><div className="space-operations" key={p.placement}><UI.Button type="button" onClick={()=>{
          if(p.canvasId===canvasId && p.nodeIds.length) locate(p.nodeIds);
          else {close();openReference({kind:"canvas",id:p.canvasId,teamId,nodeId:p.nodeIds[0]});}
        }}>{t("定位")} · {p.title}</UI.Button>
          {prepare&&editable&&links&&<UI.Button type="button" disabled={busy} onClick={()=>void run({action:"preview",request:{mode:"one",object:item.id,view:p.canvasId,placement:p.placement}})}>{t("仅此处独立")}</UI.Button>}
        </div>)}
      </div>}
    </li>)}</ul>
    {!!page && (offset>0 || page.more) && <nav>
      <UI.Button type="button" disabled={!offset} onClick={()=>setOffset(v=>v-100)}>{t("上一页")}</UI.Button>
      <UI.Button type="button" disabled={!page.more} onClick={()=>setOffset(v=>v+100)}>{t("下一页")}</UI.Button>
    </nav>}
  </div>;
}
