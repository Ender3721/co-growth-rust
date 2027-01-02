import {LinkedGraphPreview} from "./LinkedGraphPreview";
import {useManager} from "./manage/service";
import {CardLock} from "./manage/CardLock";
import {ProjectShare} from "./online/ProjectShare";
import {Connection} from "./online/service";
import type {AccountControls} from "./useAccount";
import {BookOpenCheck,BriefcaseBusiness,ChevronDown,ChevronUp,Pencil,Send} from "lucide-react";
import {EditLibraryCard,OrganizeCard} from "./CardDialogs";
import {useProgress} from "./reading/progress";
import {getUiLanguage,intlLocale,t} from "../i18n";
import {useEffect,useRef,useState,type CSSProperties} from "react";
import {ArrowUpRight,ChevronLeft,ChevronRight,Link2,Maximize2,Pin,PinOff,Plus,RotateCcw,Star,Trash2} from "lucide-react";
import {CardSummary,cardLabel} from "./CardSummary";
import type {ObjectKind,ProjectCategory,ProjectSummary} from "@co-growth/contracts/graph";
import {CanvasProjectPreview} from "../CanvasProjectPreview";
import {validDrawing,type CanvasObject} from "../canvasObjects";
import {setObjectFavorite} from "../features/space-objects";
import {failure,type Repository} from "./repository";
import {ProjectReader} from "./ProjectReader";
import {ProjectComposer} from "./ProjectComposer";
import {browseCards,typeNames,type CardFilters,type LibraryPage} from "./cardBrowse";
import {CardControls,CardSections,useCardDisplay} from "./CardControls";
import "./projects.css";

export const projectNames={canvas:"画布",graph:"联图",card:"卡片"};
const titles={canvas:"CANVAS PROJECTS",graph:"GRAPH PROJECTS",card:"CARD PROJECTS"};
const descriptions={
  canvas:"项目列表仅用于浏览和管理。打开项目后，才会进入可拖动、缩放和编辑的全屏画布。",
  graph:"点击项目打开全屏联图。可以缩放、移动视野、展开节点查看正文。",
  card:"点击项目阅读全文。在卡片详情中查看使用位置、联动和版本记录。"
};
const sections={canvas:{general:"综合",summary:"摘要"},graph:{build:"搭建",conversation:"对话",document:"文档"},card:{}};
const options:Partial<Record<ProjectCategory,string>>={pinned:"已置顶",starred:"已收藏",placed:"已放置",unplaced:"未放置",removed:"已移出"};

export type ProjectPosition={initial?:boolean;category:ProjectCategory;offset:number;scroll?:number;cards?:CardFilters};
export const firstPage:ProjectPosition={category:"all",offset:0,initial:true};
type Props={
  account:AccountControls; friends:boolean;
  study:boolean;cloudStudy:boolean;kind:ObjectKind; space:string; repo:Repository; stars:boolean; canEdit:boolean; canCreate:boolean;
  busy:boolean; revision:number; position:ProjectPosition; move:(next:ProjectPosition)=>void;
  searchFocus?:{node?:string;unplaced?:boolean};
  reading?:string;read:(key?:string)=>void;personal:boolean;syncAvailable:boolean;
  offline:boolean; hideOffline:boolean;
  refreshLibrary?:()=>Promise<boolean>;refreshing:boolean;recycle?:()=>void;
  createCanvas:()=>void; created:()=>void; inspect:(id:string)=>void; open:(view:string)=>void;
};



function Preview({item,kind}:{item:ProjectSummary;kind:ObjectKind}){
  if(kind==="graph")return <LinkedGraphPreview graph={{...item,node_count:item.count??0}}/>;
  return <CanvasProjectPreview canvas={{
    id:item.id,title:item.title,canvas_type:"knowledge_discovery",updated_at:new Date(item.updated).toISOString(),
    node_count:item.count??0,preview_edges:item.preview_edges??[],
    preview_nodes:(item.preview_nodes??[]).map(n=>({...n,type:"note",drawing:validDrawing(n.drawing as CanvasObject)}))
  }}/>;
}

function summary(item:ProjectSummary,kind:ObjectKind){
  return t("{0} 个节点",item.count)+(kind==="graph"?" · "+t("{0} 条连线",item.lines):"");
}

export function ProjectLibrary({account,friends,study,cloudStudy,kind,space,repo,stars,canEdit,canCreate,busy,revision,position,move,open,inspect,createCanvas,created,reading,read,searchFocus,personal,syncAvailable,offline,hideOffline,refreshLibrary,refreshing,recycle}:Props){
  const label=projectNames[kind];
  const category=position.initial&&personal&&kind!=="card"?(kind==="canvas"?"general":"build"):
    !stars&&position.category==="starred"?"all":position.category;
  const {offset}=position;
  const removed=category==="removed";
  const cards=kind==="card";
  const filters=cards&&(personal||position.cards?.family!=="personal"&&position.cards?.view!=="packs")?position.cards:undefined;
  const family=filters?.family;
  const display=useCardDisplay();
  const [data,show]=useState<LibraryPage>();
  const [loading,wait]=useState(true);
  const [error,report]=useState("");
  const manager=useManager();
  const [sharing,choose]=useState("");
  const pressed=useRef<{id:string;x:number;y:number}|null>(null);
  const [cardDialog,showCardDialog]=useState<{item:ProjectSummary;mode:"edit"|"pack"}>();
  function savedCard(){
    showCardDialog(undefined);refresh(v=>v+1);created();
  }
  const sharingCard=data?.items.find(item=>item.id===sharing&&item.accountCard);
  const [working,lock]=useState(false);
  const [serial,refresh]=useState(0);
  const [composing,compose]=useState(false);
  const resume=useRef(position.scroll);
  const blocked=working||busy;
  const progress=useProgress(space,study&&kind==="card",cloudStudy,revision);
  const scores=new Map(progress.items?.map(item=>[item.id,item]));
  useEffect(()=>{
    const ctrl=new AbortController();
    report("");wait(true);
    const request=kind==="card"?browseCards(repo,category,offset,filters??{},ctrl.signal):repo.projects(kind,category,offset,ctrl.signal);
    void request.then(page=>{
      if(ctrl.signal.aborted)return;
      if(!page.items.length&&offset){
        move({category,cards:filters,offset:Math.max(0,Math.min(offset-page.limit,Math.floor((page.total-1)/page.limit)*page.limit))});
        return;
      }
      show(kind==="card"?{...page,items:page.items.map(item=>({...item,title:cardLabel(item)}))}:page);
    }).catch(e=>{if(!ctrl.signal.aborted)report(failure(e));})
      .finally(()=>{if(!ctrl.signal.aborted)wait(false);});
    return ()=>ctrl.abort();
  },[kind,category,repo,offset,revision,serial,move,filters]);
  useEffect(()=>{
    if(!data||resume.current==null)return;
    const y=resume.current;
    resume.current=undefined;
    window.scrollTo(0,y);
  },[data]);
  function change(category:ProjectCategory,offset=0,next=filters){
    show(undefined);wait(true);move({category,offset,cards:next});window.scrollTo(0,0);
  }
  function update(next:CardFilters){
    change(category,0,{...filters,...next});
  }
  function classify(value:string){
    const family=value==="personal"||value==="content"?value:undefined;
    change(family?"all":value as ProjectCategory,0,cards?{order:filters?.order,family,view:filters?.view}:undefined);
  }
  async function action(task:()=>Promise<unknown>){
    if(blocked)return;
    lock(true);report("");
    try{await task();refresh(v=>v+1);}catch(e){report(failure(e));}
    finally{lock(false);}
  }
  function toggleRemoved(item:ProjectSummary){
    if(!removed&&!confirm(t("将「{0}」移出项目列表？内容和已有联动都会保留，可在分类“已移出”中恢复。",item.title)))return;
    void action(()=>repo.send({action:"removeProject",object:item.id,removed:!removed}));
  }
  function card(item:ProjectSummary){
    const view=kind==="canvas"&&canEdit?item.view:null;
    const score=scores.get(item.id);
    const linked=Boolean(cards&&personal&&syncAvailable&&item.accountCard&&!removed);
    const shareLabel=t("分享");
    function openProject(){
      if(item.viewProtected){if(!linked||offline)report(t("联网验证查看密钥后可阅读。"));else manager.open({page:"read",item});return;}
      if(view)open(view);
      else if(kind==="canvas")inspect(item.id);
      else read(item.id);
    }
    const studyLabel=score?t(score.enabled?"移出学习":"加入学习")+" · "+t(score.cloud?"账号":"本机"):"";
    const pin=t(item.pinned?"取消置顶{0}":"置顶{0}",item.title);
    const star=t(item.favorite?"取消收藏{0}":"收藏{0}",item.title);
    const remove=t(removed?"恢复{0}":"移出列表{0}",item.title);
    if(kind==="card"){
      const collapsed=display.folded(item.id);
      const fold=t(collapsed?"展开“{0}”":"收起“{0}”",item.title);
      const editable=!removed&&canCreate&&!item.viewProtected;
      const content=!item.cardType||item.cardType==="knowledge"||item.cardType==="engineering";
      const available=linked&&!offline&&!item.privacyLocked;
      const position=t("查看位置和联动");
      const brief=item.privacyLocked||(!item.image&&(item.excerpt?.length??0)<=85);
      return <article className="canvas-project-card lc-card-tile" key={item.id} data-collapsed={collapsed} data-brief={brief}>
        <div className="lc-card-toolbar">
          {!removed&&<button type="button" className="canvas-project-action lc-pin" disabled={blocked} aria-pressed={item.pinned} title={pin} aria-label={pin}
            onClick={()=>void action(()=>repo.send({action:"pinProject",object:item.id,pinned:!item.pinned}))}>
            {item.pinned?<PinOff size={16}/>:<Pin size={16}/>}</button>}
          {editable&&<button type="button" className="canvas-project-action" title={t("编辑卡片")} aria-label={t("编辑卡片")+" "+item.title} disabled={blocked}
            onClick={()=>showCardDialog({item,mode:"edit"})}><Pencil size={16}/></button>}
          {available&&content&&account.workspaceAccess&&<button type="button" className="canvas-project-action" title={t("放入卡片包")} aria-label={t("放入卡片包")+" "+item.title}
            disabled={blocked} onClick={()=>showCardDialog({item,mode:"pack"})}><BriefcaseBusiness size={16}/></button>}
          {available&&<button className="canvas-project-action lc-project-send" type="button" disabled={blocked}
            aria-label={shareLabel+" "+item.title} title={shareLabel} onClick={()=>choose(item.id)}><Send size={16}/></button>}
          <button type="button" className="canvas-project-action lc-card-fold" title={fold} aria-label={fold} aria-expanded={!collapsed} onClick={()=>display.toggle(item.id)}>
            {collapsed?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</button>
        </div>
        <button type="button" className="canvas-project-open" aria-label={t("打开卡片")+" "+item.title} disabled={blocked}
          onPointerDown={e=>{pressed.current=e.isPrimary&&!e.shiftKey?{id:item.id,x:e.clientX,y:e.clientY}:null;}}
          onPointerCancel={()=>{pressed.current=null;}}
          onClick={e=>{
            const start=pressed.current;pressed.current=null;
            const selected=window.getSelection();
            if(!e.detail||(start?.id===item.id&&Math.hypot(start.x-e.clientX,start.y-e.clientY)<=6&&
              !(selected&&!selected.isCollapsed&&e.currentTarget.contains(selected.anchorNode))))openProject();
          }}>
          <CardSummary item={item} repo={repo} collapsed={collapsed} mastery={score?.mastery}
            type={data?.details?.subtype?undefined:t(typeNames[item.cardType??"knowledge"])}/>
        </button>
        {(!collapsed||removed)&&<div className="lc-card-actions">
          {score&&!removed&&!item.privacyLocked&&<button type="button" className="canvas-project-action lc-study-action" title={studyLabel}
            disabled={blocked||progress.busy} aria-pressed={score.enabled} aria-label={studyLabel+" "+item.title} onClick={()=>void progress.toggle(score)}>
            <BookOpenCheck size={16}/></button>}
          {linked&&!offline&&<CardLock item={item} disabled={blocked} report={report}/>}
          {!removed&&<button type="button" className="canvas-project-action lc-project-details" title={position+" · "+t("画布来源")} aria-label={position+" "+item.title}
            disabled={blocked} onClick={()=>inspect(item.id)}><Link2 size={16}/></button>}
          {stars&&!removed&&<button type="button" className="canvas-project-action lc-project-star" title={star} aria-label={star}
            aria-pressed={item.favorite} disabled={blocked} onClick={()=>void action(()=>setObjectFavorite(space,item.id,!item.favorite))}>
            <Star size={16} fill={item.favorite?"currentColor":"none"}/></button>}
          <button type="button" className={"canvas-project-action "+(removed?"lc-restore":"canvas-project-delete")} disabled={blocked}
            title={remove} aria-label={remove} onClick={()=>toggleRemoved(item)}>
            {removed?<RotateCcw size={16}/>:<Trash2 size={16}/>}</button>
        </div>}
        {!collapsed&&!item.privacyLocked&&!!item.keywords?.length&&<div className="lc-card-keywords" aria-label={t("关键词")}>
          {item.keywords.map(tag=><span key={tag} title={tag}>{tag}</span>)}
        </div>}
      </article>;
    }
    return <article className="canvas-project-card" key={item.id}>
      <button className="canvas-project-open" aria-label={t("打开"+label)+" "+item.title} disabled={blocked}
        onClick={openProject}>
        <Preview item={item} kind={kind}/>
        <div className="canvas-project-copy">
          <span>{t(label)}</span><h3 title={item.title}>{item.title}</h3>
          <p>{summary(item,kind)}{item.updated>0&&<> {t("· 更新于")}<time title={new Date(item.updated).toLocaleString()}> {new Date(item.updated).toLocaleDateString(intlLocale(),{month:"long",day:"numeric"})}</time></>}</p>
        </div>
        <span className="canvas-open-hint">{view?<><Maximize2 size={15}/>{t("打开全屏画布")}</>:<><ArrowUpRight size={15}/>{t("查看"+label)}</>}</span>
      </button>
      {!removed&&<button className="canvas-project-action lc-pin" disabled={blocked} aria-pressed={item.pinned} title={pin} aria-label={pin}
        onClick={()=>void action(()=>repo.send({action:"pinProject",object:item.id,pinned:!item.pinned}))}>
        {item.pinned?<PinOff size={16}/>:<Pin size={16}/>}</button>}
      {stars&&kind!=="canvas"&&!removed&&<button className="canvas-project-action lc-project-star" title={star} aria-label={star}
        aria-pressed={item.favorite} disabled={blocked} onClick={()=>void action(()=>setObjectFavorite(space,item.id,!item.favorite))}>
        <Star size={16} fill={item.favorite?"currentColor":"none"}/></button>}
      {!removed&&<button className={"canvas-project-action lc-project-details"+(stars&&kind!=="canvas"?" with-star":"")} title={t("查看位置和联动")} aria-label={t("查看位置和联动")+" "+item.title}
        disabled={blocked} onClick={()=>inspect(item.id)}><Link2 size={16}/></button>}
      <button className={"canvas-project-action "+(removed?"lc-restore":"canvas-project-delete")} disabled={blocked}
        title={remove} aria-label={remove} onClick={()=>toggleRemoved(item)}>
        {removed?<RotateCcw size={16}/>:<Trash2 size={16}/>}</button>
    </article>;
  }
  const type=data?.details?.subtype;
  const personalCards=family==="personal";
  const gridStyle=cards&&display.columns!=="auto"?{"--lc-columns":display.columns} as CSSProperties:undefined;
  return <section className="canvas-library lc-projects" data-kind={kind} aria-labelledby="projects-title">
    {progress.error&&<p role="alert">{progress.error} <button className="lc-text" onClick={progress.reload}>{t("刷新学习安排")}</button></p>}
    <div className="canvas-library-head">
      <div><span>{personalCards?"PERSONAL CARDS":titles[kind]}</span>
        <h2 id="projects-title">{type&&data?t("{0} 张{1}",data.total,t(typeNames[type])):personalCards&&data?t("{0} 张个人卡",data.total):
          getUiLanguage()==="en"?t(label+"项目")+(data?" ("+data.total+")":""):(data?data.total+" 个":"")+t(label+"项目")}</h2>
        <p>{personalCards?t("包括性格倾向、学习倾向、工作取向、基本信息、经历经验和说话风格六类。"):removed?t("从本机项目列表移出的内容仍保留在库中。点击恢复可放回原列表。"):t(descriptions[kind])}</p>
      </div>
      <div className="library-header-controls">
        <label className="card-view-selector"><span>{t("分类")}</span>
          <select aria-label={t("分类")} value={family??category} disabled={blocked} onChange={e=>classify(e.target.value)}>
            {personal&&Object.entries(sections[kind]).map(([key,text])=><option value={key} key={key}>{t(text)}</option>)}
            <option value="all">{t("全部")}</option>
            {!cards&&personal&&<option value="local">{t("未同步到账号")}</option>}
            {cards&&<option value="content">{t("内容")}</option>}
            {cards&&personal&&<option value="personal">{t("个人")}</option>}
            {(Object.keys(options) as ProjectCategory[]).filter(k=>k!=="all"&&(k!=="starred"||stars)).map(k=><option value={k} key={k}>{t(options[k]!)}</option>)}
          </select>
        </label>
        {cards&&<CardControls filters={filters??{}} update={update} blocked={blocked} display={display} empty={!data?.items.length}
          offline={offline} hideOffline={hideOffline} universe={space==="personal"} personal={personal} recycle={recycle}/>}
        {canCreate&&!personalCards&&<button className="primary-button inline" disabled={blocked} onClick={()=>kind==="canvas"?createCanvas():compose(true)}>
          <Plus size={17}/><span>{kind==="canvas"?t("新建空白画布"):t("新建"+label)}</span>
        </button>}
      </div>
    </div>
    {error&&<p className="form-error" role="alert">{error} <button className="lc-text" onClick={()=>refresh(v=>v+1)}>{t("重新读取")}</button></p>}
    {loading&&!data&&<p className="lc-empty" role="status">{t("加载中…")}</p>}
    {cards&&data?.details&&<CardSections filters={filters??{}} update={update} blocked={blocked} details={data.details} refreshLibrary={refreshLibrary?async()=>{
      report("");
      if(!await refreshLibrary())report(t("宝石暂时未能读取，请点击刷新重试。"));
    }:undefined} refreshing={refreshing} offline={offline}/>}
    {data&&<div className="canvas-project-grid" style={gridStyle} data-columns={cards?display.columns:undefined} data-folded={cards&&display.collapsed} aria-busy={loading}>{data.items.map(card)}</div>}
    {data&&!data.items.length&&!error&&<div className="lc-project-empty">
      <p>{t((category==="all"&&!family&&(!filters?.view||filters.view==="list")?"当前空间还没有":"没有符合分类的")+label)}</p>
      {(category!=="all"||family||filters?.view&&filters.view!=="list")&&<button className="lc-text" onClick={()=>change("all",0,{order:filters?.order})}>{t("查看全部"+label)}</button>}
    </div>}
    {data&&data.total>data.limit&&<nav className="lc-project-pages" aria-label={t("项目翻页")}>
      <button disabled={blocked||!offset} onClick={()=>change(category,offset-data.limit)}><ChevronLeft size={16}/>{t("上一页")}</button>
      <span>{offset/data.limit+1} / {Math.ceil(data.total/data.limit)}</span>
      <button disabled={blocked||offset+data.limit>=data.total} onClick={()=>change(category,offset+data.limit)}>{t("下一页")}<ChevronRight size={16}/></button>
    </nav>}
    {cards&&cardDialog?.mode==="edit"&&<EditLibraryCard key={cardDialog.item.id} item={cardDialog.item} repo={repo} close={()=>showCardDialog(undefined)} saved={savedCard}/>}
    {cards&&cardDialog?.mode==="pack"&&personal&&account.workspaceAccess&&!offline&&<OrganizeCard key={cardDialog.item.id} item={cardDialog.item} repo={repo} close={()=>showCardDialog(undefined)} saved={savedCard}/>}
    {sharingCard&&personal&&syncAvailable&&!offline&&<Connection.Provider value={account}>
      <ProjectShare item={sharingCard} key={account.device?.id+":"+sharingCard.accountCard+":"+sharingCard.version} friends={friends} close={()=>choose("")}/>
    </Connection.Provider>}
    {reading&&kind!=="canvas"&&<ProjectReader searchFocus={searchFocus} syncAvailable={syncAvailable} id={reading} kind={kind} repo={repo} items={data?.items??[]}
      select={read} close={()=>read()} details={id=>{read();inspect(id);}}/>}
    {composing&&kind!=="canvas"&&<ProjectComposer personal={personal} kind={kind} repo={repo} close={()=>compose(false)}
      created={()=>{compose(false);change("all",0,{});refresh(v=>v+1);created();}}/>}
  </section>;
}
