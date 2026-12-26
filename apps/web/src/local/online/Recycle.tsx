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
  function recover(item:Item){
    if(!confirm("要把「"+item.title+"」恢复到云端个人空间吗？"))return;
    tell("");
    void restore.run(async send=>{
      await send({action:"restore",id:item.id});
      tell("「"+item.title+"」已恢复到云端个人空间。");
      list.reload();
      if(account.device?.personal)void account.sync();
    });
  }
  return <section className="lc-net-pane">
    <div className="lc-net-bar"><h3>云端个人空间</h3><button className="secondary-button inline" onClick={list.reload} disabled={list.busy}><RefreshCw size={15}/>刷新</button></div>
    <p className="lc-net-note">这里显示在云端删除的画布和联图。{account.device?.personal?"恢复后会随个人空间同步到本机。":"当前设备没有开启个人空间同步。"}</p>
    <Status {...list}/><Status {...restore}/>
    {done&&<p role="status">{done}</p>}
    {list.data?.items.map(item=><div className="lc-net-bar lc-net-recycle" key={item.id}>
      <div><b>{item.title}</b><small>{item.kind==="canvas"?"画布":"联图"} · 删除于 {date(item.deleted_at)}</small></div>
      <button className="secondary-button inline" disabled={restore.busy} onClick={()=>recover(item)}><RotateCcw size={15}/>恢复</button>
    </div>)}
    {list.data&&!list.data.items.length&&<div className="lc-net-empty"><Trash2 size={28}/>回收空间是空的</div>}
  </section>;
}
