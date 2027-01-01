import {useEffect,useState} from "react";
import {sourceCatalogSchema,type SourceItem,type QuestionSelection} from "@co-growth/contracts/question-sources";
import {getUiLanguage} from "../../i18n";
import "./questionMaterials.css";

type Choice={mode:QuestionSelection["library"]|"settings";items:SourceItem[]};
type Catalog=(text:string,offset:number,signal:AbortSignal)=>Promise<unknown>;
const initial:Choice={mode:"settings",items:[]};
export function useQuestionMaterials(){
  const [value,change]=useState<Choice>(initial);
  const materials:QuestionSelection|undefined=value.mode==="settings"?undefined:{
    library:value.mode,card_ids:value.items.filter(i=>i.kind==="card").map(i=>i.id),
    pack_ids:value.items.filter(i=>i.kind==="pack").map(i=>i.id)
  };
  return {value,change,materials,valid:value.mode!=="manual"||!!value.items.length,clear:()=>change(initial)};
}

export function QuestionMaterials({value,change,load,disabled}:{
  value:Choice;change:(next:Choice)=>void;load:Catalog;disabled:boolean;
}){
  const en=getUiLanguage()==="en";
  const [query,search]=useState("");
  const [offset,page]=useState(0);
  const [attempt,retry]=useState(0);
  const [results,show]=useState<{items:SourceItem[];more:boolean}>();
  const [error,fail]=useState(false);
  const manual=value.mode==="manual";
  useEffect(()=>{
    if(!manual){search("");page(0);return;}
    const ctrl=new AbortController();
    show(undefined);fail(false);
    const delay=setTimeout(()=>{
      load(query.trim(),offset,ctrl.signal).then(data=>{
        if(!ctrl.signal.aborted)show(sourceCatalogSchema.parse(data));
      }).catch(()=>{if(!ctrl.signal.aborted)fail(true);});
    },query?220:0);
    return ()=>{clearTimeout(delay);ctrl.abort();};
  },[manual,load,query,offset,attempt]);
  function same(a:SourceItem,b:SourceItem){return a.id===b.id&&a.kind===b.kind;}
  function toggle(item:SourceItem){
    const items=value.items.filter(i=>!same(i,item));
    if(items.length===value.items.length)items.push(item);
    change({...value,items});
  }
  const full=(item:SourceItem)=>value.items.filter(i=>i.kind===item.kind).length>=(item.kind==="pack"?30:100);
  return <div className="qa-materials">
    <label>{en?"Cards for this question":"本次参考"}
      <select value={value.mode} disabled={disabled} onChange={e=>change({mode:e.target.value as Choice["mode"],items:[]})}>
        <option value="settings">{en?"Use settings":"按设置"}</option>
        <option value="auto">{en?"Automatic":"自动选择"}</option>
        <option value="manual">{en?"Choose cards":"指定卡片"}</option>
        <option value="off">{en?"No personal cards":"不参考个人卡片"}</option>
      </select>
    </label>
    {manual&&<div className="qa-materials-picker">
      <input type="search" maxLength={200} disabled={disabled} placeholder={en?"Search cards and packs":"搜索卡片和卡牌包"}
        aria-label={en?"Search cards and packs":"搜索卡片和卡牌包"} value={query} onChange={e=>{page(0);search(e.target.value);}}
        onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
      <div className="qa-materials-tags">
        {!value.items.length&&<small>{en?"Choose at least one card or pack":"请至少选择一张卡片或一个卡牌包"}</small>}
        {value.items.map(item=><button type="button" key={item.kind+item.id} disabled={disabled}
          onClick={()=>toggle(item)} aria-label={(en?"Remove ":"移除 ")+item.title}>{item.title} ×</button>)}
      </div>
      {error?<button type="button" onClick={()=>retry(n=>n+1)}>{en?"Could not load. Retry":"加载失败，点击重试"}</button>:
        !results?<small role="status">{en?"Loading…":"加载中…"}</small>:<div className="qa-materials-results">
        {results.items.map(item=>{
          const checked=value.items.some(i=>same(item,i));
          return <label key={item.kind+item.id}>
            <input type="checkbox" checked={checked} onChange={()=>toggle(item)} disabled={disabled||(!checked&&full(item))}/>
            <span>{item.kind==="pack"?(en?"Pack · ":"卡牌包 · "):""}{item.title}{item.kind==="pack"?" ("+item.count+")":""}</span>
          </label>;
        })}
        {!results.items.length&&<small>{en?"No matches":"没有匹配的资料"}</small>}
      </div>}
      {(!!offset||results?.more)&&<div className="qa-materials-tags">
        <button type="button" disabled={disabled||!offset} onClick={()=>page(offset-100)}>{en?"Previous":"上一页"}</button>
        <button type="button" disabled={disabled||!results?.more} onClick={()=>page(offset+100)}>{en?"Next":"下一页"}</button>
      </div>}
    </div>}
  </div>;
}
