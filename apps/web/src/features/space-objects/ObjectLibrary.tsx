import {useEffect,useState} from "react";
import {ChevronRight,Star} from "lucide-react";
import {type ObjectKind,type SpaceObject,type SpaceObjectDetail} from "@co-growth/contracts/graph";
import {CopyReference,objectLabel,openReference} from "../object-relations";
import {UI} from "../presentation";
import {t} from "../../i18n";
import {listSpaceObjects,readSpaceObject,type Favorites} from "./repository";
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

type Props={teamId:string;canvasId:string;editable:boolean;favorites:Favorites;locate:(ids:string[])=>void;close:()=>void};
export function ObjectLibrary({teamId,canvasId,editable,favorites,locate,close}:Props) {
  const [filter,setFilter]=useState<ObjectKind|"favorites">("favorites");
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
  },[teamId,offset,filter,favorites.revision]);
  useEffect(()=>{
    setDetail(undefined);
    if(!chosen)return;
    const controller=new AbortController();
    void readSpaceObject(teamId,chosen,controller.signal).then(result=>{
      if(!controller.signal.aborted)setDetail(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(t("无法打开引用"));});
    return ()=>controller.abort();
  },[chosen,teamId,favorites.revision]);
  return <div className="space-library">
    <nav aria-label={t("空间对象")}>{(["favorites","card","graph","canvas"] as const).map(key=>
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
        <ObjectActions {...item} favorites={favorites} editable={editable}/>
      </div>
      {chosen===item.id && detail?.id===item.id && <div className="space-detail">
        {detail.content && <UI.Body>{detail.content}</UI.Body>}
        {detail.origins.map(o=><UI.Button type="button" key={o.id} onClick={()=>{close();openReference({kind:item.kind,id:o.id,teamId,library:true});}}>
          {t("查看来源")} · v{o.version}</UI.Button>)}
        {!detail.positions.length && <UI.Note>{t("已入库，当前没有放置位置")}</UI.Note>}
        {detail.members && <UI.Note as="p">{detail.members.map(n=>n.title||t("未命名卡片")).join("、")}</UI.Note>}
        {detail.positions.map(p=><UI.Button type="button" key={p.placement} onClick={()=>{
          if(p.canvasId===canvasId && p.nodeIds.length) locate(p.nodeIds);
          else {close();openReference({kind:"canvas",id:p.canvasId,teamId,nodeId:p.nodeIds[0]});}
        }}>{t("定位")} · {p.title}</UI.Button>)}
      </div>}
    </li>)}</ul>
    {!!page && (offset>0 || page.more) && <nav>
      <UI.Button type="button" disabled={!offset} onClick={()=>setOffset(v=>v-100)}>{t("上一页")}</UI.Button>
      <UI.Button type="button" disabled={!page.more} onClick={()=>setOffset(v=>v+100)}>{t("下一页")}</UI.Button>
    </nav>}
  </div>;
}
