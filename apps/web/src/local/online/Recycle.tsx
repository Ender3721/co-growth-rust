import {useContext,useMemo,useState} from "react";
import {Network,RefreshCw,RotateCcw,StickyNote,Trash2,Workflow} from "lucide-react";
import {t} from "../../i18n";
import {ManageButton} from "../manage/controls";
import {useRemote,useSubmit} from "../manage/service";
import {Connection,date,useAction,useRead} from "./service";
import {Status} from "./Status";
import "./recycle.css";

type Item={id:string;kind:"canvas"|"linked-graph"|"card";title:string;deleted_at:string};
type DeletedCard=Omit<Item,"kind">;
const labels={all:"全部",canvas:"画布",card:"卡片","linked-graph":"联图"};
const tabs=Object.keys(labels) as (keyof typeof labels)[];
const icon={canvas:Workflow,card:StickyNote,"linked-graph":Network};
const key=(item:Item)=>item.kind+":"+item.id+":"+item.deleted_at;

export function Recycle(){
  const account=useContext(Connection)!;
  const canManage=account.workspaceAccess;
  const list=useRead<{items:Item[]}>({action:"recycle"});
  const cards=useRemote<{cards:DeletedCard[]}>(canManage?"trashedCards":null);
  const operation=useAction(),cardAction=useSubmit();
  const [done,tell]=useState("");
  const [search,query]=useState(""),[kind,filter]=useState<keyof typeof labels>("all");
  // Keep successfully handled rows hidden if the following refresh fails.
  // A later deletion of the same object has a new deletion time.
  const [handled,record]=useState<Set<string>>(()=>new Set());
  const items=useMemo(()=>[
    ...(list.data?.items??[]),
    ...(canManage?cards.data?.cards??[]:[]).map(card=>({...card,kind:"card" as const})),
  ].filter(item=>!handled.has(key(item))).sort((a,b)=>Date.parse(b.deleted_at)-Date.parse(a.deleted_at)),
  [list.data,cards.data,canManage,handled]);
  const term=search.trim().toLocaleLowerCase();
  const selected=kind==="card"&&!canManage?"all":kind;
  const visible=items.filter(item=>(selected==="all"||selected===item.kind)&&item.title.toLocaleLowerCase().includes(term));
  const busy=operation.busy||cardAction.busy||list.busy||cards.busy;
  function refresh(){
    list.reload();
    if(canManage)cards.reload();
  }
  function act(item:Item,permanent:boolean){
    if(busy||((item.kind==="card"||permanent)&&!canManage))return;
    const title=item.title||t("未命名");
    if(permanent&&!confirm(t("彻底删除「{0}」？删除后无法恢复。",title)))return;
    tell("");operation.clear();cardAction.clear();
    function completed(signal:AbortSignal){
      signal.throwIfAborted();
      record(old=>new Set([...old,key(item)]));
      tell(t(permanent?"「{0}」已彻底删除。":"「{0}」已恢复到云端个人空间。",title));
      refresh();
      if(account.device?.personal)void account.sync("download");
    }
    if(item.kind==="card"){
      void cardAction.run(async(send,signal)=>{
        await send({action:permanent?"purgeCard":"restoreCard",id:item.id,confirmed:true});
        completed(signal);
      });
    }else{
      void operation.run(async(send,signal)=>{
        await send(permanent?{action:"purge",id:item.id,confirmed:true}:{action:"restore",id:item.id});
        completed(signal);
      });
    }
  }
  return <section className="lc-net-pane lc-recycle">
    <div className="lc-net-bar">
      <h3>{t("云端个人空间")}</h3>
      <button className="secondary-button inline" onClick={refresh} disabled={busy}><RefreshCw size={15}/>{t("刷新")}</button>
    </div>
    <div className="lc-recycle-toolbar">
      <nav aria-label={t("回收内容分类")}>{tabs.map(tab=>{
        const unavailable=tab==="card"&&(!canManage||!cards.data);
        return <button type="button" key={tab} aria-pressed={selected===tab} disabled={unavailable} onClick={()=>filter(tab)}>
          {t(labels[tab])}<span>{unavailable?"—":items.filter(item=>tab==="all"||tab===item.kind).length}</span>
        </button>;
      })}</nav>
      <input type="search" aria-label={t("搜索回收内容")} placeholder={t("搜索回收内容")} value={search} onChange={e=>query(e.target.value)}/>
    </div>
    <small>{t("画布与联图恢复后需要重建分享链接。恢复卡片时不找回旧版本和画布引用。")}</small>
    {!canManage&&account.device?.personal&&account.accessChecked&&<ManageButton to="access" className="lc-text">{t("允许本机操作个人空间后，可查看回收的卡片、彻底删除回收内容。")}</ManageButton>}
    <Status {...list}/><Status {...operation}/>
    {canManage&&<><Status {...cards}/><Status {...cardAction}/></>}
    {done&&<p className="lc-recycle-notice" role="status">{done}</p>}
    {visible.map(item=>{
      const Icon=icon[item.kind];
      return <div className="lc-net-bar lc-net-recycle" key={key(item)}>
        <div className="lc-recycle-label">
          <Icon size={20} aria-hidden="true"/>
          <div><b>{item.title||t("未命名")}</b>
            <small>{t(labels[item.kind])} · {t("删除于 {0}",date(item.deleted_at))}</small>
          </div>
        </div>
        <div className="lc-trash-actions">
          <button className="secondary-button inline" disabled={busy} onClick={()=>act(item,false)}><RotateCcw size={15}/>{t("恢复")}</button>
          {canManage&&<button className="lc-text danger" disabled={busy} onClick={()=>act(item,true)}><Trash2 size={15}/>{t("彻底删除")}</button>}
        </div>
      </div>;
    })}
    {!visible.length&&list.data&&!busy&&!list.error&&!(canManage&&cards.error)&&<div className="lc-net-empty"><Trash2 size={28}/>
      {items.length||term||selected!=="all"?t("没有匹配的内容"):t("回收空间是空的")}
    </div>}
  </section>;
}
