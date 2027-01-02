import {useEffect,useRef,useState} from "react";
import {Settings2,X} from "lucide-react";
import {sourceCatalogSchema,questionOptionsSchema,questionSelectionSchema,type QuestionOptions,type SourceItem,type QuestionSelection,type WebSearchProvider} from "@co-growth/contracts/question-sources";
import {getUiLanguage,t} from "../../i18n";
import "./questionMaterials.css";

type Choice={mode:Exclude<QuestionSelection["library"],"inherit">|"settings";items:SourceItem[];background:SourceItem[];
  scope:"once"|"count"|"session"|"permanent";remaining:number;web:"settings"|"off"|"auto"|"always";
  providers:WebSearchProvider[];custom:string[];resolveTitles?:boolean};
type Catalog=(text:string,offset:number,signal:AbortSignal,background:boolean,ids?:string[])=>Promise<unknown>;
type Providers=(signal:AbortSignal)=>Promise<unknown>;
type Props={value:Choice;change:(next:Choice)=>boolean;load:Catalog;providers:Providers;disabled:boolean;personal:boolean};
const initial:Choice={mode:"settings",items:[],background:[],scope:"once",remaining:2,web:"settings",providers:[],custom:[]};
const modes={settings:"按设置",auto:"自动选择",manual:"指定卡片",off:"不参考个人卡片"};
const webLabels={settings:"按设置",auto:"按需联网",always:"每次联网",off:"不联网"};
const names={tavily:"Tavily 网页搜索",zhihu:"知乎站内搜索",zhihu_global:"知乎全网搜索"};

function selection(value:Choice):QuestionSelection|undefined{
  const specific=value.web!=="off"&&!!(value.providers.length||value.custom.length);
  if(value.mode==="settings"&&value.web==="settings"&&!specific)return;
  return {
    library:value.mode==="settings"?"inherit":value.mode,
    card_ids:value.items.filter(i=>i.kind==="card").map(i=>i.id),
    pack_ids:value.items.filter(i=>i.kind==="pack").map(i=>i.id),
    ...(value.background.length?{background_card_ids:value.background.map(i=>i.id)}:{}),
    ...(value.web==="settings"?{}:{web:value.web}),
    ...(specific?{web_providers:value.providers}:{}),
    ...(specific&&value.custom.length?{custom_api_ids:value.custom}:{})
  };
}
function readChoice(key:string):Choice{
  if(!key)return initial;
  try{
    const raw=JSON.parse(localStorage.getItem(key)||"null");
    if(!raw||!["once","count","permanent"].includes(raw.scope)||!Number.isInteger(raw.remaining)||raw.remaining<1||raw.remaining>100)return initial;
    const s=questionSelectionSchema.parse(raw.materials);
    const named=(ids:string[],kind:SourceItem["kind"],label:string)=>ids.map((id,i)=>({id,kind,title:t(label,i+1),unavailable:true}));
    return {resolveTitles:!!(s.card_ids.length||s.pack_ids.length||s.background_card_ids?.length),mode:s.library==="inherit"?"settings":s.library,scope:raw.scope,remaining:raw.remaining,
      items:[...named(s.card_ids,"card","资料卡 {0}"),...named(s.pack_ids,"pack","卡片包 {0}")],
      background:named(s.background_card_ids??[],"card","背景卡 {0}"),web:s.web??"settings",providers:s.web_providers??[],custom:s.custom_api_ids??[]};
  }catch{return initial;}
}
const inaccessible=()=>t("所选资料已锁定、删除或不可访问。请移除相关卡片或卡片包后再提问。");
const unavailable=(choice:Choice)=>[...choice.background,...choice.items].some(item=>item.unavailable);
async function lookup(load:Catalog,items:SourceItem[],background:boolean,signal:AbortSignal){
  if(!items.length)return items;
  const result=sourceCatalogSchema.parse(await load("",0,signal,background,items.map(item=>item.id)));
  const visible=new Map(result.items.map(item=>[item.kind+item.id,item]));
  return items.map(item=>visible.get(item.kind+item.id)??item);
}

export function useQuestionMaterials(owner:string,load:Catalog,personal=true){
  const key=owner?"cg.knowledge.question.v1:"+owner:"";
  const [state,set]=useState(()=>({key,value:readChoice(key)}));
  const [error,warn]=useState("");
  const [attempt,retry]=useState(0),[failed,fail]=useState(false);
  useEffect(()=>{
    if(state.key!==key){set({key,value:readChoice(key)});warn("");}
    const sync=(e:StorageEvent)=>{if(e.key===key)set({key,value:readChoice(key)});};
    window.addEventListener("storage",sync);return ()=>window.removeEventListener("storage",sync);
  },[key,state.key]);
  const choice=state.key===key?state.value:initial;
  const resolving=personal&&!!choice.resolveTitles;
  useEffect(()=>{
    fail(false);
    if(!resolving)return;
    const controller=new AbortController(),signal=controller.signal;
    void Promise.all([lookup(load,choice.items,false,signal),lookup(load,choice.background,true,signal)]).then(([items,background])=>{
      if(!signal.aborted)set(previous=>previous.value===choice&&previous.key===key?
        {key,value:{...choice,items,background,resolveTitles:false}}:previous);
    }).catch(()=>{if(!signal.aborted)fail(true);});
    return ()=>controller.abort();
  },[choice,key,resolving,load,attempt]);
  const value:Choice=personal?choice:{...choice,mode:"off",items:[],background:[]};
  function change(choice:Choice){
    const next=choice.resolveTitles?{...choice,resolveTitles:false}:choice;
    try{
      // Store IDs, never question text, card titles, images or API credentials.
      const materials=selection(next);
      if(key){
        if(materials&&next.scope!=="session")localStorage.setItem(key,JSON.stringify({scope:next.scope,remaining:next.remaining,materials}));
        else localStorage.removeItem(key);
      }
      set({key,value:next});warn("");return true;
    }catch{
      if(next===initial||next.scope==="session"){set({key,value:next});return true;}
      return false;
    }
  }
  function consumed(){
    if(value.scope!=="once"&&value.scope!=="count"||!personal&&choice.mode!=="off")return;
    const next=value.scope==="count"&&value.remaining>1?{...value,remaining:value.remaining-1}:initial;
    if(!change(next)){set({key,value:next});warn(t("当前提问配置仅在本页更新，重新打开时请核对剩余次数。"));}
  }
  const materials=selection(value);
  return {value,change,personal,materials,error:!resolving&&unavailable(value)?inaccessible():error,consumed,
    refreshing:resolving&&!failed,retry:resolving&&failed?()=>retry(n=>n+1):undefined,
    valid:!resolving&&!unavailable(value)&&(!materials||questionSelectionSchema.safeParse(materials).success),
    reset:()=>set({key,value:initial})};
}

export function QuestionMaterials(props:Props&{error:string;refreshing:boolean;retry?:()=>void}){
  const [open,toggle]=useState(false);
  const {value,disabled}=props;
  const chosen=[...value.background,...value.items];
  const summary=value.mode==="manual"?t("已指定 {0} 项",chosen.length):t(modes[value.mode]);
  const duration=value.scope==="count"?t("剩余 {0} 次",value.remaining):value.scope==="permanent"?t("长期"):value.scope==="session"?t("本页"):"";
  return <div className="qa-materials">
    <button type="button" className="qa-configure" disabled={disabled||props.refreshing} aria-haspopup="dialog" onClick={()=>toggle(true)}>
      <Settings2 size={16}/><strong>{t("配置提问")}</strong>
      <span>{[summary,value.web!=="settings"&&t(webLabels[value.web]),duration].filter(Boolean).join(" · ")}</span>
    </button>
    {!!chosen.length&&<div className="qa-chosen">{chosen.map(item=><span key={item.kind+item.id}>{item.title}</span>)}</div>}
    {props.refreshing&&<small role="status">{t("正在核对已选资料…")}</small>}
    {props.retry&&<button type="button" onClick={props.retry}>{t("来源加载失败，点击重试")}</button>}
    {props.error&&<small role="alert">{props.error}</small>}
    {open&&!disabled&&<Configure key={String(props.personal)} {...props} close={()=>toggle(false)}/>}
  </div>;
}
function toggled<T>(list:T[],id:T){return list.includes(id)?list.filter(item=>item!==id):[...list,id];}

function Configure({value:current,change:save,load,providers,personal,close}:Props&{close:()=>void}){
  const [value,change]=useState(current);
  const dialog=useRef<HTMLDialogElement>(null);
  const [options,list]=useState<QuestionOptions>();
  const [problem,warn]=useState(false);
  const [again,refresh]=useState(0);
  const [error,say]=useState("");
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    warn(false);
    void providers(ctrl.signal).then(raw=>{
      if(!ctrl.signal.aborted)list(questionOptionsSchema.parse(raw));
    }).catch(()=>{if(!ctrl.signal.aborted)warn(true);});
    return ()=>ctrl.abort();
  },[providers,again]);
  const defaults=options?.defaults;
  const defaultLibrary=defaults?.library&&defaults.library!=="inherit"?t(modes[defaults.library]):"";
  const defaultWeb=defaults?.web&&defaults.web!=="inherit"?t(webLabels[defaults.web]):"";
  const manual=value.mode==="manual";
  const custom=options?.custom??[];
  const invalidCount=value.scope==="count"&&(!Number.isInteger(value.remaining)||value.remaining<1||value.remaining>100);
  const controls=!!value.custom.length||!!value.providers.length;
  const update=(partial:Partial<Choice>)=>change({...value,...partial});
  function apply(next:Choice){
    if(!save(next))say(t("未能保存提问配置，请检查本机存储。"));
    else close();
  }
  return <dialog className="qa-config-panel" ref={dialog} aria-label={t("配置提问")}
    onKeyDown={event=>{if(event.key==="Enter"&&event.target instanceof HTMLInputElement)event.preventDefault();}}
    onCancel={event=>{event.preventDefault();close();}}>
    <header><h3>{t("配置提问")}</h3><button type="button" onClick={close} aria-label={t("关闭")}><X size={17}/></button></header>
    <label>{t("生效范围")}<select value={value.scope} onChange={e=>update({scope:e.target.value as Choice["scope"]})}>
      <option value="once">{t("下一次提问")}</option><option value="count">{t("指定次数")}</option>
      <option value="session">{t("本页后续提问")}</option><option value="permanent">{t("此设备的知我问答长期生效")}</option>
    </select></label>
    {value.scope==="count"&&<label>{t("提问次数")}<input type="number" value={value.remaining||""} min={1} max={100}
      onChange={e=>update({remaining:Number(e.target.value)})}/></label>}
    {invalidCount&&<small role="alert">{t("请输入 1 至 100 次")}</small>}
    {personal&&<CardChoices background load={load} items={value.background} change={background=>
      update({background,...(background.length&&["off","settings"].includes(value.mode)?{mode:"manual" as const}:{})})}/>}
    <label>{t("知识库材料")}<select aria-label={t("知识库材料")} disabled={!personal} value={value.mode} onChange={e=>{
      const mode=e.target.value as Choice["mode"];
      update({mode,items:[],...(["off","settings"].includes(mode)?{background:[]}:{})});
    }}>
      {Object.entries(modes).map(([id,label])=><option value={id} key={id}>{t(label)}{id==="settings"&&defaultLibrary?" · "+defaultLibrary:""}</option>)}
    </select></label>
    {!personal&&<small>{t("已关闭个人空间访问。仍可使用问题、图片和联网搜索。")}</small>}
    {manual&&<CardChoices load={load} items={value.items} change={items=>update({items})}/>}
    {manual&&!value.items.length&&!value.background.length&&<small>{t("请至少选择一张卡片或一个卡片包")}</small>}
    <label>{t("联网检索")}<select aria-label={t("联网检索")} value={value.web} onChange={e=>
      update({web:e.target.value as Choice["web"],...(e.target.value==="off"?{providers:[],custom:[]}:{})})}>
      {Object.entries(webLabels).map(([id,label])=><option value={id} key={id}>{t(label)}{id==="settings"&&defaultWeb?" · "+defaultWeb:""}</option>)}
    </select></label>
    {value.web!=="off"&&<fieldset className="qa-providers"><legend>{t("联网来源")}</legend>
      <button type="button" className="qa-default-sources" aria-pressed={!controls} onClick={()=>update({providers:[],custom:[]})}>{t("使用账号设置")}</button>
      {options?.providers.map(({id,configured})=><label key={id}><input type="checkbox" disabled={!configured&&!value.providers.includes(id)}
        checked={value.providers.includes(id)} onChange={()=>update({providers:toggled(value.providers,id)})}/>{t(names[id])}{!configured&&" · "+t("未配置")}</label>)}
      {custom.map(item=><label key={item.id}><input type="checkbox" checked={value.custom.includes(item.id)}
        disabled={!value.custom.includes(item.id)&&value.custom.length>=5}
        onChange={()=>update({custom:toggled(value.custom,item.id)})}/>{item.name}</label>)}
      {value.custom.filter(id=>!custom.some(item=>item.id===id)).map(id=><label key={id}>
        <input type="checkbox" checked onChange={()=>update({custom:toggled(value.custom,id)})}/>{t("已删除或未加载的 API")}</label>)}
      {!controls&&defaults&&<small>{[...(defaults.web_providers??[]).map(id=>t(names[id])),
        ...custom.filter(v=>defaults.custom_api_ids?.includes(v.id)).map(v=>v.name)].join("、")}</small>}
      {problem&&<button type="button" onClick={()=>refresh(n=>n+1)}>{t("来源加载失败，点击重试")}</button>}
    </fieldset>}
    {error&&<small role="alert">{error}</small>}
    {unavailable(value)&&<small role="alert">{inaccessible()}</small>}
    <footer><button type="button" onClick={()=>apply(initial)}>{t("恢复入口设置")}</button>
      <button type="button" onClick={close}>{t("取消")}</button>
      <button type="button" className="qa-accept" disabled={invalidCount||unavailable(value)||manual&&!value.items.length&&!value.background.length}
        onClick={()=>apply(value)}>{t("应用")}</button></footer>
  </dialog>;
}

function CardChoices({background=false,items,change,load}:{background?:boolean;items:SourceItem[];change:(items:SourceItem[])=>void;load:Catalog}){
  const label=t(background?"背景卡":"资料卡或卡片包");
  const en=getUiLanguage()==="en";
  const [query,search]=useState("");
  const [offset,page]=useState(0);
  const [attempt,retry]=useState(0);
  const [results,show]=useState<{items:SourceItem[];more:boolean}>();
  const [error,fail]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    show(undefined);fail(false);
    const delay=setTimeout(()=>{
      load(query.trim(),offset,ctrl.signal,background).then(data=>{
        if(!ctrl.signal.aborted)show(sourceCatalogSchema.parse(data));
      }).catch(()=>{if(!ctrl.signal.aborted)fail(true);});
    },query?220:0);
    return ()=>{clearTimeout(delay);ctrl.abort();};
  },[background,load,query,offset,attempt]);
  function same(a:SourceItem,b:SourceItem){return a.id===b.id&&a.kind===b.kind;}
  function toggle(item:SourceItem){
    const next=items.filter(i=>!same(i,item));
    if(next.length===items.length)next.push(item);
    change(next);
  }
  const full=(item:SourceItem)=>items.filter(i=>i.kind===item.kind).length>=(item.kind==="pack"?30:100);
  return <fieldset className="qa-materials-picker"><legend>{label}</legend>
    <input type="search" maxLength={200} placeholder={t("查找{0}",label)} aria-label={t("查找{0}",label)}
      value={query} onChange={e=>{page(0);search(e.target.value);}}/>
    <div className="qa-materials-tags">
      {items.map(item=>{
        const title=results?.items.find(i=>same(i,item))?.title??item.title;
        return <button type="button" key={item.kind+item.id} onClick={()=>toggle(item)}
          aria-label={(en?"Remove ":"移除 ")+title}>{title} ×</button>;
      })}
    </div>
    {error?<button type="button" onClick={()=>retry(n=>n+1)}>{t("加载失败，点击重试")}</button>:
      !results?<small role="status">{t("加载中…")}</small>:<div className="qa-materials-results">
      {results.items.map(item=>{
        const checked=items.some(i=>same(item,i));
        return <label key={item.kind+item.id}>
          <input type="checkbox" checked={checked} onChange={()=>toggle(item)} disabled={!checked&&(item.unavailable||full(item))}/>
          <span>{item.kind==="pack"?t("卡片包")+" · ":""}{item.title}{item.kind==="pack"?" ("+item.count+")":""}{item.unavailable&&" · "+t(item.count===0?"空卡片包":"包含锁定或不可用的卡片")}</span>
        </label>;
      })}
      {!results.items.length&&<small>{t("没有匹配的资料")}</small>}
    </div>}
    {(!!offset||results?.more)&&<div className="qa-materials-tags">
      <button type="button" disabled={!offset} onClick={()=>page(offset-100)}>{t("上一页")}</button>
      <button type="button" disabled={!results?.more} onClick={()=>page(offset+100)}>{t("下一页")}</button>
    </div>}
  </fieldset>;
}
