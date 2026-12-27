import {LOCAL_FILES} from "./cgraph/space";
import {t,useUiLanguage} from "../i18n";
import {useEffect,useState,type ReactNode} from "react";
import {Footprints,Sparkles,Trash2,ArrowUpRight,Blocks,BrainCircuit,ChevronRight,LayoutDashboard,Lightbulb,Menu,Plus,Search,Settings,UsersRound,X} from "lucide-react";
import type {ObjectKind,SpaceObject} from "@co-growth/contracts/graph";
import {CanvasIcon,CardIcon,FriendIcon,LinkedGraphIcon} from "../ConceptIcons";
import {SidebarResizeHandle} from "../SidebarResizeHandle";
import {onlineModules,onlinePanel,names,type OnlinePanel} from "./online/features";
import {WorkbenchNavigation,OfflineLabel,type Availability} from "../workbench-ui";
import {Brand} from "./Brand";
import {NetworkMode} from "./NetworkMode";
import type {AccountControls} from "./useAccount";
import {PersonalActivityHeatmap} from "../PersonalActivityHeatmap";
import {PersonalPlans} from "../PersonalPlans";
import {QuickStart} from "./QuickStart";
import type {CanvasDetail} from "../types";
import {failure,type Catalog,type Filter,type Repository,type View} from "./repository";
import "./home.css";

export const localSidebarWidth=234;
export type Panel=OnlinePanel|"library"|"settings"|"spaces"|"canvases"|"tools"|"study"|"generate"|"explain";
const labels={card:"卡片",canvas:"画布",graph:"联图",favorites:"收藏"};
const icons={canvas:CanvasIcon,card:CardIcon,graph:LinkedGraphIcon};
const kinds=["canvas","graph","card"] as const;
type Props={
  localPage:boolean;localQuery:string;searchLocal:(query:string)=>void;
  repo:Repository; catalog:Catalog; current?:View; space:string; panel?:Panel; filter:Filter;
  transfer?:ReactNode; moduleState:(id:string)=>Availability;
  wide:boolean; collapsed:boolean; width:number; resize:(n:number)=>void; collapse:(v:boolean)=>void;
  busy:boolean; enabled:(k:string)=>boolean; offline:boolean; explainVisible:boolean; connection:AccountControls; children?:ReactNode;
  detail?:CanvasDetail; connected:(slot:string)=>boolean;
  createCanvas:()=>void; selectSpace:(id:string)=>void; selectView:(id:string,feature?:"guide"|"engineering"|"card")=>void;
  page:(panel?:Panel,filter?:Filter,id?:string)=>void; build:()=>void;
};

function LibrarySearch({repo,catalog,page,canRead,selectView,canEdit}:Pick<Props,"repo"|"catalog"|"page"|"selectView">&{canRead:boolean;canEdit:boolean}){
  const [query,type]=useState(""),[open,show]=useState(false);
  const [results,found]=useState<SpaceObject[]>(),[error,report]=useState("");
  const term=query.trim().toLowerCase();
  const views=catalog.views.filter(v=>v.title.toLowerCase().includes(term));
  useEffect(()=>{
    found(undefined);report("");
    if(!term||!canRead||!open)return;
    const abort=new AbortController();
    const timer=setTimeout(()=>void repo.search(term,abort.signal).then(data=>{
      if(!abort.signal.aborted)found(data.items);
    }).catch(e=>{if(!abort.signal.aborted)report(failure(e));}),160);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[repo,term,canRead,open,catalog]);
  const close=()=>{show(false);type("");};
  function choose(item:SpaceObject){
    const v=canEdit&&item.kind==="canvas"&&catalog.views.find(v=>v.object===item.id);
    close();if(v)selectView(v.id);else page("library",item.kind,item.id);
  }
  return <div className="library-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))show(false);}}
    onKeyDown={e=>{if(e.key==="Escape")close();}}>
    <label className="global-search"><Search size={17}/>
      <input type="search" aria-label="搜索当前空间" placeholder={canRead?"搜索画布、联图、卡片或正文":"搜索画布"}
        maxLength={120} value={query} onChange={e=>{type(e.target.value);show(true);}} onFocus={()=>show(true)}
        onKeyDown={e=>{if(e.key==="Enter"&&open&&term){
          if(canRead&&results?.[0])choose(results[0]);
          else if(!canRead&&views[0]){close();selectView(views[0].id);}
        }}}/>
    </label>
    {open&&term&&<div className="library-search-results" aria-live="polite">
      {canRead?error?<p role="alert">{error}</p>:!results?<p>正在查找…</p>:results.length?
        results.map(item=>{const Icon=icons[item.kind];return <button key={item.id} onClick={()=>choose(item)}>
          <Icon size={18}/><span>{item.title}</span><small>{labels[item.kind]}</small></button>;}):
        <p>没有找到匹配的内容</p>:views.length?views.map(v=><button key={v.id} onClick={()=>{close();selectView(v.id);}}>
          <CanvasIcon size={18}/><span>{v.title}</span></button>):<p>没有找到匹配的画布</p>}
    </div>}
  </div>;
}

function Overview({current,catalog,createCanvas,page,selectView,enabled,build,busy,space,detail,connected,repo}:Props){
  const counts=catalog.counts;
  const read=enabled("object.operations");
  const edit=enabled("canvas.workspace");
  const views=[...catalog.views].sort((a,b)=>Number(b.id===current?.id)-Number(a.id===current?.id));
  const go=(kind:ObjectKind)=>page("library",kind);
  const metrics=read&&counts&&<div className="stat-band">
        {kinds.map(kind=>{const Icon=icons[kind];return <button key={kind} className="metric" onClick={()=>go(kind)}>
          <span><Icon size={18}/>{labels[kind]}</span><strong>{counts[kind]}</strong>
        </button>;})}
      </div>;
  return <div className="dashboard-layout page-enter lc-overview">
    {enabled("home.start")&&<QuickStart repo={repo} views={catalog.views} detail={detail}
      connected={connected} enabled={enabled} page={page} createCanvas={createCanvas} open={selectView} build={build} busy={busy}/>}
    <div className="workbench-overview">
      {enabled("home.activity")?<PersonalActivityHeatmap key={space} activity={catalog.activity} accountActivity={catalog.accountActivity}>{metrics}</PersonalActivityHeatmap>:metrics}
      {enabled("plans.ui")&&<PersonalPlans key={space} space={space}/>}
      <section className="dashboard-main dashboard-summaries">
        <div className="section-block">
          <div className="section-title compact"><h2>我的画布</h2>
            {edit&&<button className="secondary-button inline compact" onClick={createCanvas}><Plus size={16}/>新建画布</button>}
          </div>
          {!edit?<p>画布编辑已暂停。<button className="lc-text" onClick={()=>page("settings")}>打开基础设置</button></p>:
            views.length?<div className="lc-resume">
              {views.slice(0,6).map(v=><button key={v.id} onClick={()=>selectView(v.id)} disabled={busy}>
                <CanvasIcon size={22}/><span>{v.title}<small>{v.count} 张卡片</small></span>
                {v.id===current?.id?<b>打开画布 <ArrowUpRight size={15}/></b>:<ChevronRight size={17}/>}
              </button>)}
              {views.length>6&&<button onClick={()=>go("canvas")}>查看全部画布 <ChevronRight size={16}/></button>}
            </div>:<button className="lc-text" onClick={createCanvas}>创建第一幅画布</button>}
        </div>
        {!enabled("home.start")&&<div className="section-block lc-shortcuts">
          <button onClick={build} disabled={busy}><Blocks size={17}/>构建空间<ChevronRight size={15}/></button>
        </div>}
      </section>
    </div>
  </div>;
}

export function WorkHome(props:Props){
  useUiLanguage();
  const {wide,collapsed,width,resize,collapse,page,panel,filter,catalog,space,enabled,selectSpace,busy,children,connection}=props;
  const account=connection.device?.name;
  const [mobile,menu]=useState(false);
  const canRead=enabled("object.operations"),canEdit=enabled("canvas.workspace");
  const tools=enabled("file.cgraph")||enabled("ui.custom")||enabled("study.session")||canEdit&&(props.explainVisible||enabled("graph.generate")||enabled("canvas.library"));
  const active=panel==="library"?filter:panel==="generate"||panel==="explain"?"tools":panel;
  function online(id:OnlinePanel,icon:ReactNode){
    const state=props.moduleState(onlineModules[id]);
    if(state==="hidden")return null;
    const disabled=state==="offline",label=names[id];
    return <button type="button" className={"nav-button"+(panel===id?" active":"")} aria-label={label}
      title={label+(disabled?" · 离线":"")} aria-current={panel===id?"page":undefined}
      disabled={disabled} onClick={()=>{menu(false);page(id);}}>
      {icon}<span>{label}</span>{disabled&&<OfflineLabel/>}
    </button>;
  }
  function nav(label:string,icon:ReactNode,id?:Panel,kind?:Filter,badge?:number){
    const selected=active===(kind??id);
    return <button className={selected?"nav-button active":"nav-button"} aria-label={label} title={label}
      aria-current={selected?"page":undefined} onClick={()=>{menu(false);page(id,kind);}}>
      {icon}<span>{label}</span>{wide&&badge!=null&&<i>{badge}</i>}</button>;
  }
  return <>
    {mobile&&<button aria-label="收起导航" className="lc-dismiss" onClick={()=>menu(false)}/>}
    <aside id="app-sidebar" className={mobile?"sidebar sidebar-open":"sidebar"} onKeyDown={e=>{if(e.key==="Escape")menu(false);}}>
      <div className="brand-row">
        <button className="brand-link logo-only" title="Co-Growth" aria-label="返回首页" onClick={()=>{menu(false);page();}}><Brand size={64}/></button>
        <button className="icon-button sidebar-collapse" onClick={()=>collapse(!collapsed)} aria-label={collapsed?"展开侧栏":"收起侧栏"}
          aria-controls="app-sidebar" aria-expanded={!collapsed}>{collapsed?">":"<"}</button>
        <button className="icon-button mobile-close" onClick={()=>menu(false)} aria-label="关闭导航"><X size={18}/></button>
      </div>
      <WorkbenchNavigation label="主导航" items={{
        home:<div className="nav-group" role="group" aria-label="核心空间">
          {nav("首页",<LayoutDashboard size={18}/>)}
          {online("friends",<FriendIcon size={22}/>)}
          {nav("空间",<UsersRound size={18}/>,"spaces",undefined,catalog.spaces.length+Number(enabled("file.cgraph")))}
        </div>,
        content:<div className="nav-group nav-primary-sections" role="group" aria-label="内容导航">
          {kinds.filter(k=>canRead||k==="canvas"&&canEdit).map(k=>{const Icon=icons[k];
            return <div className="nav-primary-section" key={k}>{nav(labels[k],<Icon size={18}/>,canRead?"library":"canvases",canRead?k:undefined,props.localPage?undefined:catalog.counts?.[k])}</div>;})}
        </div>,
        study:<div className="nav-group">{enabled("study.session")&&nav("交互学习",<BrainCircuit size={18}/>,"study")}
          {online("knowledge-qa",<Sparkles size={18}/>)}</div>,
        tools:tools&&nav("其他功能",<Lightbulb size={18}/>,"tools"),
        traces:online("traces",<Footprints size={18}/>),recycle:online("recycle",<Trash2 size={18}/>)
      }}/>
      <div className="sidebar-footer">{nav("设置",<Settings size={18}/>,"settings")}</div>
      {!collapsed&&<SidebarResizeHandle width={width} resetWidth={localSidebarWidth} onChange={resize}/>}
    </aside>
    <main className="main-area lc-desktop">
      <header className="topbar">
        <button className="icon-button menu-button" aria-label="打开导航" onClick={()=>{collapse(false);menu(true);}}><Menu size={20}/></button>
        {props.localPage?<div className="library-search"><label className="global-search"><Search size={17}/><input type="search" aria-label={t("搜索本地空间")} placeholder={t("搜索本地文件或画布")} value={props.localQuery} onChange={e=>props.searchLocal(e.target.value)}/></label></div>:<LibrarySearch key={space} repo={props.repo} catalog={catalog} page={page} canRead={canRead} canEdit={canEdit} selectView={props.selectView}/>}
        {connection.device?<NetworkMode account={connection} settings={()=>page("settings")}/>:
          <button className="lc-device" title="账号设置" onClick={()=>page("settings")}><span>本地版</span></button>}
      </header>
      {props.transfer&&<div className="lc-background-transfer">{props.transfer}</div>}
      <div className="content-stage">
        {!onlinePanel(panel)&&panel!=="spaces"&&(panel||space!=="personal")&&<section className="workspace-switch-row" aria-label={t("当前内容空间")}>
          <UsersRound size={18}/><select data-personal={space==="personal"} aria-label={t("切换工作空间")} value={props.localPage?LOCAL_FILES:space} disabled={busy}
            onChange={event=>selectSpace(event.target.value)}>
            {catalog.spaces.map(s=><option key={s.id} value={s.id}>{s.id==="personal"?(account?account+"的个人空间":"个人空间")+" · 个人":s.title+" · 本机"}</option>)}
            {enabled("file.cgraph")&&<option value={LOCAL_FILES}>{t("本地空间 · 本地")}</option>}
          </select>
        </section>}
        {!panel&&<Overview {...props} key={space}/> }
        {children}
      </div>
    </main>
  </>;
}
