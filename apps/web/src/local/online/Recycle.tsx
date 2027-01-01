import {ManageButton} from "../manage/controls";
import {t} from "../../i18n";
import {useContext,useState} from "react";
import {RefreshCw,RotateCcw,Trash2} from "lucide-react";
import {Connection,date,useAction,useRead} from "./service";
import {Status} from "./Status";

type Item={id:string;kind:"canvas"|"linked-graph";title:string;deleted_at:string};
export function Recycle(){
  const account=useContext(Connection)!;
  const list=useRead<{items:Item[]}>({action:"recycle"});
  const restore=useAction();
  const [done,tell]=useState("");
  const [search,query]=useState(""),[kind,filter]=useState<"all"|Item["kind"]>("all");
  const items=list.data?.items.filter(item=>(kind==="all"||kind===item.kind)&&item.title.toLowerCase().includes(search.trim().toLowerCase()));
  function remove(item:Item){
    if(!account.workspaceAccess||!confirm(t("彻底删除「{0}」？删除后无法恢复。",item.title)))return;
    tell("");
    void restore.run(async send=>{
      await send({action:"purge",id:item.id,confirmed:true});
      tell(t("「{0}」已彻底删除。",item.title));
      list.reload();
    });
  }
  function recover(item:Item){
    if(!confirm(t("要把「{0}」恢复到云端个人空间吗？",item.title)))return;
    tell("");
    void restore.run(async send=>{
      await send({action:"restore",id:item.id});
      tell(t("「{0}」已恢复到云端个人空间。",item.title));
      list.reload();
      if(account.device?.personal)void account.sync();
    });
  }
  return <section className="lc-net-pane">
    <div className="lc-net-bar"><h3>{t("云端个人空间")}</h3><button className="secondary-button inline" onClick={list.reload} disabled={list.busy}><RefreshCw size={15}/>{t("刷新")}</button></div>
    <div className="lc-recycle-filters">
      <input type="search" aria-label={t("搜索回收内容")} placeholder={t("搜索回收内容")} value={search} onChange={e=>query(e.target.value)}/>
      <select aria-label={t("回收分类")} value={kind} onChange={e=>filter(e.target.value as typeof kind)}>
        <option value="all">{t("全部")}</option><option value="canvas">{t("画布")}</option><option value="linked-graph">{t("联图")}</option>
      </select>
    </div>
    {!account.workspaceAccess&&account.device?.personal&&account.accessChecked&&<ManageButton to="access" className="lc-text">{t("授权后可彻底删除自己的回收项")}</ManageButton>}
    <Status {...list}/><Status {...restore}/>
    {done&&<p role="status">{done}</p>}
    {items?.map(item=><div className="lc-net-bar lc-net-recycle" key={item.id}>
      <div><b>{item.title}</b><small>{item.kind==="canvas"?t("画布"):t("联图")} · {t("删除于 {0}",date(item.deleted_at))}</small></div>
      <div className="lc-trash-actions">
        <button className="secondary-button inline" disabled={restore.busy||list.busy} onClick={()=>recover(item)}><RotateCcw size={15}/>{t("恢复")}</button>
        {account.workspaceAccess&&<button className="lc-text danger" disabled={restore.busy||list.busy} onClick={()=>remove(item)}><Trash2 size={15}/>{t("彻底删除")}</button>}
      </div>
    </div>)}
    {items&&!items.length&&<div className="lc-net-empty"><Trash2 size={28}/>{list.data?.items.length?t("没有匹配的内容"):t("回收空间是空的")}</div>}
  </section>;
}
