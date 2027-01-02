import {useEffect,useRef,useState} from "react";
import {ChevronDown,ChevronUp,X} from "lucide-react";
import {GemArtwork} from "../../PersonalGem";
import {personalGemPortrait} from "../../personalGemPortrait";
import type {CollectedGem} from "../../personalGemTypes";
import {intlLocale,t} from "../../i18n";
import {Status} from "./controls";
import {useManager,useRemote,useSubmit} from "./service";
import "./gemCollection.css";

function date(item:CollectedGem){
  return new Date(item.collected_at).toLocaleDateString(intlLocale());
}

function Detail({item,close,removed}:{item:CollectedGem;close:()=>void;removed:()=>void}){
  const popup=useRef<HTMLDialogElement>(null);
  const [confirm,ask]=useState(false);
  const submit=useSubmit();
  useEffect(()=>{
    const dialog=popup.current!,opener=document.activeElement as HTMLElement|null;
    dialog.showModal();
    return()=>{dialog.close();if(opener?.isConnected)opener.focus({preventScroll:true});};
  },[]);
  function remove(){
    if(!confirm){ask(true);return;}
    void submit.run(async(call,signal)=>{
      await call({action:"removeGem",id:item.contributor.id,confirmed:true});
      signal.throwIfAborted();
      removed();
    });
  }
  return <dialog ref={popup} className="lc-gem-detail" aria-labelledby="lc-gem-name" onCancel={e=>{
    e.preventDefault();if(submit.busy)return;
    if(confirm)ask(false);else close();
  }}>
    <header>
      <h3 id="lc-gem-name">{item.contributor.display_name}</h3>
      <button type="button" aria-label={t("关闭")} disabled={submit.busy} onClick={close}><X size={17}/></button>
    </header>
    <GemArtwork gem={item.gem} size={164}/>
    <small>{t("收藏于 {0}",date(item))}</small>
    {item.gem.appearance&&<p>{personalGemPortrait(item.gem.appearance)}</p>}
    {confirm&&<p>{t("从遇见的宝石中移除")}</p>}
    <Status {...submit}/>
    <footer>
      <button type="button" onClick={()=>confirm?ask(false):close()} disabled={submit.busy}>{t(confirm?"取消":"返回图鉴")}</button>
      <button type="button" className="lc-gem-remove" onClick={remove} disabled={submit.busy}>{t(confirm?"确认移除":"移除")}</button>
    </footer>
  </dialog>;
}

export function GemCollection(){
  const m=useManager(),items=useRemote<{gems:CollectedGem[]}>("gems");
  const [selected,choose]=useState<CollectedGem>();
  const [expanded,expand]=useState(false);
  const revision=useRef(m.revision);
  useEffect(()=>{
    if(m.revision===revision.current)return;
    revision.current=m.revision;
    items.reload();
  },[m.revision,items.reload]);
  const gems=items.data?.gems??[];
  return <section className="lc-gem-collection" aria-label={t("遇见的宝石")}>
    <h3>{t("遇见的宝石")}{items.data&&<small>{gems.length}</small>}</h3>
    <Status {...items}/>
    {items.data&&!gems.length&&<p>{t("还没有收藏其他人的宝石。")}</p>}
    {!!gems.length&&<div className="lc-gem-grid">
      {(expanded?gems:gems.slice(0,6)).map(item=><button type="button" key={item.contributor.id}
        aria-label={t("查看 {0} 的宝石",item.contributor.display_name)} onClick={()=>choose(item)}>
        <GemArtwork gem={item.gem} size={62}/>
        <strong>{item.contributor.display_name}</strong>
        <small>{date(item)}</small>
      </button>)}
    </div>}
    {gems.length>6&&<button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
      {expanded?<ChevronUp size={15}/>:<ChevronDown size={15}/>}{t(expanded?"收起图鉴":"查看全部宝石")}
    </button>}
    {selected&&<Detail item={selected} close={()=>choose(undefined)} removed={()=>{choose(undefined);m.refresh();}}/>}
  </section>;
}
