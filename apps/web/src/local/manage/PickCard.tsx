import {useEffect,useRef,useState} from "react";
import {Check,Search} from "lucide-react";
import {sourceCatalogSchema,type SourceItem} from "@co-growth/contracts/question-sources";
import {t} from "../../i18n";
import {useRemote} from "./service";
import {Status} from "./controls";

export function SearchMaterials({selected,choose,packs=true,disabled=false,onItems}:{
  selected:(item:SourceItem)=>boolean;choose:(item:SourceItem)=>void;packs?:boolean;disabled?:boolean;onItems?:(items:SourceItem[])=>void;
}){
  const [text,set]=useState(""),[query,search]=useState({q:"",offset:0});
  useEffect(()=>{if(text.trim()!==query.q){
    const tick=setTimeout(()=>search({q:text.trim(),offset:0}),230);return()=>clearTimeout(tick);
  }},[text,query.q]);
  const result=useRemote<unknown>({action:"catalog",query:{q:query.q,offset:String(query.offset)}});
  const callback=useRef(onItems);callback.current=onItems;
  useEffect(()=>{
    const parsed=sourceCatalogSchema.safeParse(result.data);
    if(parsed.success)callback.current?.(parsed.data.items);
  },[result.data]);
  const data=sourceCatalogSchema.safeParse(result.data).data;
  const items=data?.items.filter(item=>packs||item.kind==="card");
  return <div className="mg-stack">
    <div className="mg-row">
      <Search size={16}/><input className="mg-grow" type="search" value={text} placeholder={t(packs?"搜索卡片或卡包":"搜索个人卡片")} aria-label={t(packs?"搜索卡片或卡包":"搜索个人卡片")}
        maxLength={200} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}} onChange={e=>set(e.target.value)}/>
    </div>
    <Status {...result}/>
    {items&&query.q===text.trim()&&<div className="mg-picker">
      {!items.length&&<p>{t("未找到卡片")}</p>}
      {items.map(item=><button key={item.kind+item.id} type="button" aria-pressed={selected(item)} disabled={disabled}
        onClick={()=>choose(item)}>
        <span>{item.kind==="pack"&&t("卡包 · ")}{item.title||t("无标题")}</span>{selected(item)&&<Check size={15}/>}
      </button>)}
    </div>}
    {(data?.more||query.offset>0)&&<div className="mg-between">
      <button type="button" disabled={result.busy||!query.offset} onClick={()=>search({...query,offset:Math.max(0,query.offset-100)})}>{t("上一页")}</button>
      <span>{t("第 {0} 页",Math.floor(query.offset/100)+1)}</span>
      <button type="button" disabled={result.busy||!data?.more} onClick={()=>search({...query,offset:query.offset+100})}>{t("下一页")}</button>
    </div>}
  </div>;
}
export function PickCard({value,change,disabled}:{value?:SourceItem;change:(item:SourceItem)=>void;disabled?:boolean}){
  return <>
    {value&&<strong>{t("已选")} · {value.title}</strong>}
    <SearchMaterials selected={item=>item.id===value?.id} choose={change} packs={false} disabled={disabled}/>
  </>;
}
