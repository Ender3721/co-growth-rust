import {getUiLanguage,intlLocale,t} from "../i18n";
import {useEffect,useRef,useState} from "react";
import {ArrowUpRight,ChevronLeft,ChevronRight,Link2,Maximize2,Pin,PinOff,Plus,RotateCcw,Star,Trash2} from "lucide-react";
import {CardSummary,cardLabel} from "./CardSummary";
import type {ObjectKind,ProjectCategory,ProjectPage,ProjectSummary} from "@co-growth/contracts/graph";
import {CanvasProjectPreview} from "../CanvasProjectPreview";
import {validDrawing,type CanvasObject} from "../canvasObjects";
import {setObjectFavorite} from "../features/space-objects";
import {failure,type Repository} from "./repository";
import {ProjectReader} from "./ProjectReader";
import {ProjectComposer} from "./ProjectComposer";
import {UniverseLink} from "./UniverseLink";
import "./projects.css";

export const projectNames={canvas:"画布",graph:"联图",card:"卡片"};
const titles={canvas:"CANVAS PROJECTS",graph:"GRAPH PROJECTS",card:"CARD PROJECTS"};
const descriptions={
  canvas:"项目列表仅用于浏览和管理。打开项目后，才会进入可拖动、缩放和编辑的全屏画布。",
  graph:"点击项目打开全屏联图。可以缩放、移动视野、展开节点查看正文。",
  card:"点击项目阅读全文。在卡片详情中查看使用位置、联动和版本记录。"
};
const options:Record<ProjectCategory,string>={all:"综合",pinned:"已置顶",starred:"已收藏",placed:"已放置",unplaced:"未放置",removed:"已移出"};

export type ProjectPosition={category:ProjectCategory;offset:number;scroll?:number};
export const firstPage:ProjectPosition={category:"all",offset:0};
type Props={
  kind:ObjectKind; space:string; repo:Repository; stars:boolean; canEdit:boolean; canCreate:boolean;
  busy:boolean; revision:number; position:ProjectPosition; move:(next:ProjectPosition)=>void;
  searchFocus?:{node?:string;unplaced?:boolean};
  reading?:string;read:(key?:string)=>void;personal:boolean;syncAvailable:boolean;
  offline:boolean; hideOffline:boolean;
  createCanvas:()=>void; created:()=>void; inspect:(id:string)=>void; open:(view:string)=>void;
};

function Preview({item,kind}:{item:ProjectSummary;kind:ObjectKind}){
  return <CanvasProjectPreview graph={kind==="graph"} canvas={{
    id:item.id,title:item.title,canvas_type:"knowledge_discovery",updated_at:new Date(item.updated).toISOString(),
    node_count:item.count??0,preview_edges:item.preview_edges??[],
    preview_nodes:(item.preview_nodes??[]).map(n=>({...n,type:"note",drawing:validDrawing(n.drawing as CanvasObject)}))
  }}/>;
}

function summary(item:ProjectSummary,kind:ObjectKind){
  return t("{0} 个节点",item.count)+(kind==="graph"?" · "+t("{0} 条连线",item.lines):"");
}

export function ProjectLibrary({kind,space,repo,stars,canEdit,canCreate,busy,revision,position,move,open,inspect,createCanvas,created,reading,read,searchFocus,personal,syncAvailable,offline,hideOffline}:Props){
  const label=projectNames[kind];
  const category=!stars&&position.category==="starred"?"all":position.category;
  const {offset}=position;
  const removed=category==="removed";
  const [data,show]=useState<ProjectPage>();
  const [loading,wait]=useState(true);
  const [error,report]=useState("");
  const [working,lock]=useState(false);
  const [serial,refresh]=useState(0);
  const [composing,compose]=useState(false);
  const resume=useRef(position.scroll);
  const blocked=working||busy;
  useEffect(()=>{
    const ctrl=new AbortController();
    report("");wait(true);
    void repo.projects(kind,category,offset,ctrl.signal).then(page=>{
      if(ctrl.signal.aborted)return;
      if(!page.items.length&&offset){
        move({category,offset:Math.max(0,offset-page.limit)});
        return;
      }
      show(kind==="card"?{...page,items:page.items.map(item=>({...item,title:cardLabel(item)}))}:page);
    }).catch(e=>{if(!ctrl.signal.aborted)report(failure(e));})
      .finally(()=>{if(!ctrl.signal.aborted)wait(false);});
    return ()=>ctrl.abort();
  },[kind,category,repo,offset,revision,serial,move]);
  useEffect(()=>{
    if(!data||resume.current==null)return;
    const y=resume.current;
    resume.current=undefined;
    window.scrollTo(0,y);
  },[data]);
  function change(category:ProjectCategory,offset=0){
    show(undefined);wait(true);move({category,offset});window.scrollTo(0,0);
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
    const pin=t(item.pinned?"取消置顶{0}":"置顶{0}",item.title);
    const star=t(item.favorite?"取消收藏{0}":"收藏{0}",item.title);
    const remove=t(removed?"恢复{0}":"移出列表{0}",item.title);
    return <article className="canvas-project-card" key={item.id}>
      <button className="canvas-project-open" aria-label={t("打开"+label)+" "+item.title} disabled={blocked}
        onClick={()=>view?open(view):kind==="canvas"?inspect(item.id):read(item.id)}>
        {kind==="card"?<CardSummary item={item} repo={repo}/>:<>
        <Preview item={item} kind={kind}/>
        <div className="canvas-project-copy">
          <span>{t(label)}</span><h3 title={item.title}>{item.title}</h3>
          <p>{summary(item,kind)}{item.updated>0&&<> {t("· 更新于")}<time title={new Date(item.updated).toLocaleString()}> {new Date(item.updated).toLocaleDateString(intlLocale(),{month:"long",day:"numeric"})}</time></>}</p>
        </div>
        </>}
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
  return <section className="canvas-library lc-projects" data-kind={kind} aria-labelledby="projects-title">
    <div className="canvas-library-head">
      <div><span>{titles[kind]}</span>
        <h2 id="projects-title">{getUiLanguage()==="en"?t(label+"项目")+(data?" ("+data.total+")":""):(data?data.total+" 个":"")+t(label+"项目")}</h2>
        <p>{removed?t("从本机项目列表移出的内容仍保留在库中。点击恢复可放回原列表。"):t(descriptions[kind])}</p>
      </div>
      <div className="library-header-controls">
        <label className="card-view-selector"><span>{t("分类")}</span>
          <select value={category} disabled={blocked} onChange={e=>change(e.target.value as ProjectCategory)}>
            {(Object.keys(options) as ProjectCategory[]).filter(k=>k!=="starred"||stars).map(k=><option value={k} key={k}>{t(options[k])}</option>)}
          </select>
        </label>
        {kind==="card"&&space==="personal"&&<UniverseLink compact offline={offline} hideOffline={hideOffline}/>}
        {canCreate&&<button className="primary-button inline" disabled={blocked} onClick={()=>kind==="canvas"?createCanvas():compose(true)}>
          <Plus size={17}/><span>{kind==="canvas"?t("新建空白画布"):t("新建"+label)}</span>
        </button>}
      </div>
    </div>
    {error&&<p className="form-error" role="alert">{error} <button className="lc-text" onClick={()=>refresh(v=>v+1)}>{t("重新读取")}</button></p>}
    {loading&&!data&&<p className="lc-empty" role="status">{t("加载中…")}</p>}
    {data&&<div className="canvas-project-grid" aria-busy={loading}>{data.items.map(card)}</div>}
    {data&&!data.items.length&&!error&&<div className="lc-project-empty">
      <p>{t((category==="all"?"当前空间还没有":"没有符合分类的")+label)}</p>
      {category!=="all"&&<button className="lc-text" onClick={()=>change("all")}>{t("查看全部"+label)}</button>}
    </div>}
    {data&&data.total>data.limit&&<nav className="lc-project-pages" aria-label={t("项目翻页")}>
      <button disabled={blocked||!offset} onClick={()=>change(category,offset-data.limit)}><ChevronLeft size={16}/>{t("上一页")}</button>
      <span>{offset/data.limit+1} / {Math.ceil(data.total/data.limit)}</span>
      <button disabled={blocked||offset+data.limit>=data.total} onClick={()=>change(category,offset+data.limit)}>{t("下一页")}<ChevronRight size={16}/></button>
    </nav>}
    {reading&&kind!=="canvas"&&<ProjectReader searchFocus={searchFocus} syncAvailable={syncAvailable} id={reading} kind={kind} repo={repo} items={data?.items??[]}
      select={read} close={()=>read()} details={id=>{read();inspect(id);}}/>}
    {composing&&kind!=="canvas"&&<ProjectComposer personal={personal} kind={kind} repo={repo} close={()=>compose(false)}
      created={()=>{compose(false);change("all");refresh(v=>v+1);created();}}/>}
  </section>;
}
