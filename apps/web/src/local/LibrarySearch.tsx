import {useEffect,useMemo,useRef,useState} from "react";
import {Search} from "lucide-react";
import {CanvasIcon,CardIcon,LinkedGraphIcon} from "../ConceptIcons";
import {t} from "../i18n";
import {failure,type Catalog,type Repository} from "./repository";
import type {SearchHit,SearchTarget} from "@co-growth/contracts/graph";

const labels={card:"卡片",graph:"联图",canvas:"画布"};
const icons={canvas:CanvasIcon,card:CardIcon,graph:LinkedGraphIcon};
type Row={key:string;title:string;kind:SearchHit["kind"];id:string;target?:SearchTarget;hint?:string};
type Props={repo:Repository;catalog:Catalog;canRead:boolean;canEdit:boolean;
  locate:(view:string,node?:string)=>void;
  read:(kind:SearchHit["kind"],id:string,node?:string,unplaced?:boolean)=>void};

function rowsFor(items:SearchHit[],canEdit:boolean){
  const seen=new Set<string>(),rows:Row[]=[];
  for(const {id,title,kind,targets} of items){
    const available=targets.filter(target=>target.kind!=="canvas"||canEdit);
    if(!available.length){
      rows.push({key:JSON.stringify([kind,id]),id,title,kind,
        hint:kind==="card"&&!targets.length?t("尚未放置"):undefined});
      continue;
    }
    available.forEach((target,i)=>{
      // A placed object and its original knowledge card may match the same query.
      const key=JSON.stringify([kind,title,target.kind,target.id,target.node]);
      if(seen.has(key))return;
      seen.add(key);
      const position=available.length>1?" · "+(i+1)+"/"+available.length:"";
      rows.push({key,id,title,kind,target,hint:kind==="canvas"?undefined:
        t(labels[target.kind])+" · "+target.title+position});
    });
  }
  return rows;
}

export function LibrarySearch({repo,catalog,canRead,canEdit,locate,read}:Props){
  const [query,type]=useState(""),[open,show]=useState(false);
  const [results,found]=useState<{term:string;items:SearchHit[];more:boolean}>(),[error,report]=useState("");
  const term=query.trim().toLowerCase(),box=useRef<HTMLDivElement>(null);
  const [active,select]=useState(0),[limit,extend]=useState(40);
  const rows=useMemo<Row[]>(()=>{
    if(!term||!open)return [];
    if(!canRead)return catalog.views.filter(v=>v.title.toLowerCase().includes(term)).map(v=>({
      key:v.id,title:v.title,kind:"canvas",id:v.object,target:{kind:"canvas",id:v.id,title:v.title}
    }));
    return results?.term===term?rowsFor(results.items,canEdit):[];
  },[results,term,canRead,canEdit,open,catalog]);
  useEffect(()=>{
    found(undefined);report("");select(0);extend(40);
    if(!term||!canRead||!open)return;
    const abort=new AbortController();
    const timer=setTimeout(()=>void repo.search(term,abort.signal).then(data=>{
      if(!abort.signal.aborted)found({...data,term});
    }).catch(e=>{if(!abort.signal.aborted)report(t(failure(e)));}),160);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[repo,term,canRead,open,catalog]);
  useEffect(()=>{
    box.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:"nearest"});
  },[active,rows]);
  const close=()=>{show(false);type("");};
  function choose(row:Row){
    close();
    const target=row.target;
    if(target?.kind==="canvas")locate(target.id,target.node);
    else if(target)read("graph",target.id,target.node);
    else read(row.kind,row.id,undefined,row.kind==="card"&&!!row.hint);
  }
  return <div className="library-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))show(false);}}
    onKeyDown={e=>{if(e.key==="Escape")close();}}>
    <label className="global-search"><Search size={17}/>
      <input type="search" aria-label={t("搜索当前空间")} placeholder={canRead?t("搜索画布、联图、卡片或正文"):t("搜索画布")}
        maxLength={120} value={query} onChange={e=>{type(e.target.value);show(true);select(0);}} onFocus={()=>show(true)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!open||!term||!rows.length)return;
          if(e.key==="Enter"&&rows[active]){e.preventDefault();choose(rows[active]);}
          if(e.key==="ArrowDown"||e.key==="ArrowUp"){
            e.preventDefault();
            const next=Math.min(rows.length-1,Math.max(0,active+(e.key==="ArrowDown"?1:-1)));
            select(next);if(next>=limit)extend(limit+40);
          }
        }}/>
    </label>
    {open&&term&&<div className="library-search-results lc-search-results" ref={box} aria-live="polite">
      {error?<p role="alert">{error}</p>:canRead&&results?.term!==term?<p>{t("正在查找…")}</p>:rows.length?<>
        {rows.slice(0,limit).map((row,i)=>{
          const Icon=icons[row.kind];
          return <button key={row.key} className="search-node-result" data-active={i===active}
            onClick={()=>choose(row)} onMouseDown={e=>e.preventDefault()}>
            <Icon size={18}/><span><strong>{row.title||t("未命名卡片")}</strong>
              {row.hint&&<small title={row.hint}>{row.hint}</small>}</span>
            <small>{t(labels[row.kind])}</small>
          </button>;
        })}
        {rows.length>limit?<button onMouseDown={e=>e.preventDefault()} onClick={()=>extend(limit+40)}>{t("显示更多")}</button>:
          results?.more&&<p>{t("仅显示前 100 条匹配内容，请缩小搜索范围。")}</p>}
      </>:<p>{canRead?t("没有找到匹配的内容"):t("没有找到匹配的画布")}</p>}
    </div>}
  </div>;
}
