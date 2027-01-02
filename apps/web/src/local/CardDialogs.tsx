import {useEffect,useRef,useState} from "react";
import {BriefcaseBusiness,Check,Plus,X} from "lucide-react";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {t} from "../i18n";
import {failure,type Repository} from "./repository";
import {useManager,useRemote,useSubmit} from "./manage/service";

interface Props {item:ProjectSummary; repo:Repository; close:()=>void; saved:()=>void}
function useDialog(){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
  return dialog;
}

export function EditLibraryCard({item,repo,close,saved}:Props){
  const dialog=useDialog();
  const attempt=useRef<{body:string;key:string}|undefined>(undefined);
  const [pending,wait]=useState(false),[ready,loaded]=useState(false);
  const [error,report]=useState(""),[title,rename]=useState(""),[body,write]=useState("");
  useEffect(()=>{
    const abort=new AbortController();
    void repo.document(item.id,abort.signal).then(doc=>{
      if(abort.signal.aborted)return;
      if(doc.version!==item.version||doc.kind!=="card"||item.viewProtected)
        throw Error(t("卡片已变化，请重新打开。"));
      rename(doc.title);write(doc.nodes[0].content);loaded(true);
    }).catch(e=>{if(!abort.signal.aborted)report(failure(e));});
    return ()=>abort.abort();
  },[repo,item.id,item.version,item.viewProtected]);
  async function submit(){
    if(!ready||pending||!title.trim())return;
    wait(true);report("");
    const command={action:"editCard" as const,object:item.id,version:item.version,title:title.trim(),content:body};
    const payload=JSON.stringify(command);
    if(attempt.current?.body!==payload)attempt.current={body:payload,key:crypto.randomUUID()};
    try{await repo.send(command,attempt.current.key);saved();}
    catch(e){report(failure(e));wait(false);}
  }
  return <dialog className="lc-panel lc-compose" ref={dialog} aria-label={t("编辑卡片")}
    onCancel={e=>{e.preventDefault();if(!pending)close();}}>
    <header><h2>{t("编辑卡片")}</h2><button className="lc-icon" aria-label={t("关闭")} disabled={pending} onClick={close}><X size={18}/></button></header>
    <form onSubmit={e=>{e.preventDefault();void submit();}}>
      {ready?<><label className="lc-field">{t("卡片标题")}
        <input required maxLength={240} disabled={pending} value={title} onChange={e=>rename(e.target.value)}/></label>
        <label className="lc-field">{t("卡片正文")}
          <textarea rows={10} maxLength={100000} value={body} disabled={pending} onChange={e=>write(e.target.value)}/>
        </label></>:!error&&<p role="status">{t("正在读取卡片…")}</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="lc-buttons">
        <button type="button" disabled={pending} onClick={close}>{t("取消")}</button>
        <button className="lc-primary" disabled={pending||!title.trim()||!ready}>{t("保存")}</button>
      </div>
    </form>
  </dialog>;
}
type Pack={id:string;name:string;card_ids:string[]};
export function OrganizeCard({item,close,saved}:Props){
  const dialog=useDialog(),m=useManager();
  const packs=useRemote<{packs:Pack[]}>("cardPacks");
  const engineering=useRemote<{packs:Pack[]}>({action:"cardPacks",query:{card_type:"engineering"}});
  const action=useSubmit();
  const [name,edit]=useState("");
  const [created,add]=useState<Pack[]>([]);
  const list=[...(packs.data?.packs??[]),...(engineering.data?.packs??[]),...created];
  const busy=action.busy||m.account.syncing;
  const [done,finish]=useState(false);
  function update(selected?:Pack){
    const label=name.trim();
    if(busy||!item.accountCard||(!selected&&!label))return;
    const card=item.accountCard;
    void action.run(async call=>{
      let pack=selected;
      if(!pack){
        const data=await call<{pack:Pack}>({action:"createCardPack",body:{name:label,card_type:item.cardType==="engineering"?"engineering":"knowledge"}});
        pack=data.pack;const made=pack;add(all=>[...all,made]);edit("");
      }
      const enabled=!pack.card_ids.includes(card);
      const result=await call<{pack_id:string;card_id:string;enabled:boolean}>({action:"packCard",id:pack.id,target:card,body:{enabled}});
      if(result.pack_id!==pack.id||result.card_id!==card||result.enabled!==enabled)
        throw Error(t("卡片已变化，请重新打开。"));
      finish(true);
      if(!await m.account.sync("library"))return t("账号已更新。请同步后核对本机卡片。");
      saved();
    });
  }
  return <dialog ref={dialog} className="lc-panel lc-compose" aria-label={t("放入卡片包")}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><h2>{t("放入卡片包")}</h2><button className="lc-icon" aria-label={t("关闭")} disabled={busy} onClick={close}><X size={18}/></button></header>
    <p>{item.title}</p>
    {!done&&<><div className="lc-card-pack-list">{list.map(pack=>{
      const has=pack.card_ids.includes(item.accountCard!);
      return <button type="button" key={pack.id} disabled={busy} aria-pressed={has} onClick={()=>update(pack)}>
        <BriefcaseBusiness size={16}/><span>{pack.name}</span>{has&&<Check size={16}/>}
        {t(has?"移出":"加入")}
      </button>;
    })}</div>
    {(packs.busy||engineering.busy)&&<p role="status">{t("加载中…")}</p>}
    {engineering.error&&<p role="alert">{engineering.error} <button onClick={engineering.reload}>{t("重试")}</button></p>}
    {packs.error&&<p role="alert">{packs.error} <button onClick={packs.reload}>{t("重试")}</button></p>}
    <form onSubmit={e=>{e.preventDefault();update();}}>
      <label className="lc-field">{t("新建卡片包")}<input disabled={busy} value={name} maxLength={80} onChange={e=>edit(e.target.value)}/></label>
      <button className="lc-primary" disabled={busy||!name.trim()}><Plus size={16}/>{t("新建并加入")}</button>
    </form></>}
    {action.error&&<p role="alert">{action.error}</p>}
    {action.message&&<p role="status">{action.message}</p>}
  </dialog>;
}
