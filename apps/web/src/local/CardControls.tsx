import {useState} from "react";
import {ChevronsDownUp,ChevronsUpDown,Gem,LoaderCircle,RefreshCw} from "lucide-react";
import {CardColumnPicker,cardColumnOptions,type CardColumns} from "../features/presentation";
import {LibrarySortSelect} from "../LibraryListControls";
import {ManageButton} from "./manage/controls";
import {PersonalGemPreview} from "../PersonalGem";
import {t} from "../i18n";
import {useManager} from "./manage/service";
import {contentKinds,personalKinds,typeNames,type CardDetails,type CardFilters} from "./cardBrowse";

function preference(key:string,value?:string){
  try{
    const name="cg.local.cards."+key;
    if(value===undefined)return localStorage.getItem(name);
    localStorage.setItem(name,value);
  }catch{/* Session-only display choices still work when storage is disabled. */}
}
export function useCardDisplay(){
  const [columns,setColumns]=useState<CardColumns>(()=>{
    const saved=preference("columns");
    return cardColumnOptions.find(v=>v===saved)??"auto";
  });
  const [collapsed,setCollapsed]=useState(()=>preference("collapsed")==="true");
  const [overrides,change]=useState(()=>new Map<string,boolean>());
  return {columns,collapsed,
    folded:(id:string)=>overrides.get(id)??collapsed,
    toggle:(id:string)=>change(previous=>{
      const next=new Map(previous);
      if(next.has(id))next.delete(id);else next.set(id,!collapsed);
      return next;
    }),
    resize:(value:CardColumns)=>{setColumns(value);preference("columns",value);},
    fold:()=>{change(new Map());setCollapsed(!collapsed);preference("collapsed",String(!collapsed));}
  };
}

type Selection={filters:CardFilters;update:(next:CardFilters)=>void;blocked:boolean};
type Controls=Selection&{
  display:ReturnType<typeof useCardDisplay>;empty:boolean;offline:boolean;hideOffline:boolean;
  universe:boolean; personal:boolean; recycle?:()=>void;
};
export function CardControls({filters,update,blocked,display,empty,offline,hideOffline,universe,personal,recycle}:Controls){
  const manager=useManager();
  const {view="list",order="original"}=filters;
  const fold=t(display.collapsed?"展开全部卡片":"收起全部卡片");
  const visible=!offline||!hideOffline;
  return <>
    <LibrarySortSelect value={order} onChange={order=>update({order})} disabled={blocked}/>
    <div className="card-view-selector lc-card-view">
      <div className="lc-view-caption"><span>{t("视图")}</span>
        <div className="card-display-controls">
          <button type="button" className="card-display-button" title={fold} aria-label={fold} disabled={empty} onClick={display.fold}>
            {display.collapsed?<ChevronsUpDown size={15}/>:<ChevronsDownUp size={15}/>}
          </button>
          <CardColumnPicker value={display.columns} onChange={display.resize}/>
        </div>
      </div>
      <select aria-label={t("视图")} disabled={blocked} value={view} onChange={event=>{
        const next=event.currentTarget.value;
        if(next==="cluster"||next==="trash"){
          event.currentTarget.value=view;
          if(offline)return;
          if(next==="cluster"&&universe)manager.open("universe");
          if(next==="trash")recycle?.();
          return;
        }
        if(next==="list"||next==="packs"||next==="linked")update({view:next,group:undefined});
      }}>
        <option value="list">{t("卡片列表")}</option>
        {personal&&<option value="packs">{t("卡片包")}</option>}
        {universe&&visible&&<option disabled={offline||!manager.account.device} value="cluster">{t("语义宇宙")}{offline?" · "+t("离线"):!manager.account.device?" · "+t("登录后可用"):""}</option>}
        <option value="linked">{t("按联图筛选")}</option>
        {recycle&&visible&&<option value="trash" disabled={offline}>{t("回收站")}{offline&&" · "+t("离线")}</option>}
      </select>
    </div>
  </>;
}

type Sections=Selection&{details:CardDetails;refreshLibrary?:()=>void;refreshing:boolean;offline:boolean};
export function CardSections({filters,details,update,blocked,refreshLibrary,refreshing,offline}:Sections){
  const {view="list",family}=filters;
  const {gem,groups,group,counts,subtype}=details;
  const personal=family==="personal";
  const byGroup=view==="linked"||view==="packs"&&!personal;
  const label=view==="linked"?"联图":"卡片包";
  const refresh=t("刷新个性宝石");
  return <>
    {personal&&view==="list"&&<section className="personal-gem-panel" aria-label={t("个性宝石")}>
      <div className="personal-gem-heading"><h2><Gem size={19}/>{t("个性宝石")}</h2>
        {refreshLibrary&&<button type="button" className="icon-button" title={refresh} aria-label={refresh}
          disabled={blocked||refreshing||offline} onClick={refreshLibrary}>
          {refreshing?<LoaderCircle size={16} className="spin"/>:<RefreshCw size={16}/>}
        </button>}
      </div>
      {gem?.ready&&gem.appearance?<PersonalGemPreview gem={gem}/>:<p className="lc-muted">
        {t(gem?"完成性格、学习和工作取向量表后，同步即可查看个性宝石。":"同步个人空间后，可在本机查看个人卡和个性宝石。")}
      </p>}
      {!offline&&<div className="mg-row">
        {gem&&!gem.ready&&<ManageButton to={{page:"gem",mode:"claim"}}>{t("领取你的宝石")}</ManageButton>}
        <ManageButton to="gem">{t("宝石与匿名设置")}</ManageButton>
        <ManageButton to="background">{t("个人背景卡")}</ManageButton>
      </div>}
    </section>}
    {family&&<div className={"lc-card-types"+(view==="packs"&&personal?" lc-type-packs":"")} role="group" aria-label={t("卡片类型")}>
      <button aria-pressed={!subtype} disabled={blocked} onClick={()=>update({subtype:null})}>{t("全部")}<span>{Object.values(counts).reduce((sum,n)=>sum+n,0)}</span></button>
      {(personal?personalKinds:contentKinds).map(kind=><button key={kind} aria-pressed={subtype===kind} disabled={blocked}
        onClick={()=>update({subtype:kind})}>{t(typeNames[kind])}<span>{counts[kind]??0}</span></button>)}
    </div>}
    {byGroup&&(groups.length?<label className="lc-card-group">{t(label)}
      <select aria-label={t(label)} disabled={blocked} value={group} onChange={e=>update({group:e.target.value})}>
        {groups.map(item=><option key={item.id} value={item.id}>{item.name} ({item.count})</option>)}
      </select>
    </label>:<p className="lc-muted" role="status">{t(view==="linked"?"当前分类没有关联的联图。":"暂无已同步的卡片包。")}</p>)}
  </>;
}
