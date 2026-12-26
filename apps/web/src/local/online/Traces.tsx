import {useState} from "react";
import {ArrowLeft,Bookmark,ChevronLeft,ChevronRight,Footprints,RefreshCw,Search} from "lucide-react";
import {useAction,useRead,date} from "./service";
import {Status} from "./Status";
import {Reading} from "./Reading";

const tabs={all:"全部痕迹",saved:"我的收藏",mine:"我的发布"};
const kinds={all:"全部类型",canvas:"画布",graph:"联图",card:"卡片"};
type Post={id:string;title:string;introduction:string;excerpt:string;kind:keyof typeof kinds;author:string;created_at:string;
  saved:boolean;save_count:number;available:boolean;status:string;review_reason?:string};
type Page={posts:Post[];next:string|null};
type Snapshot={title:string;introduction:string;author:string;snapshot:{
  nodes:{id:string;title:string;subtitle?:string;content:string;summary?:string}[];edges:{id:string;source:string;target:string;label?:string}[]
}};

function Article({id}:{id:string}){
  const result=useRead<Snapshot>({action:"trace",id});
  const {data}=result;
  const titles=new Map(data?.snapshot.nodes.map(n=>[n.id,n.title]));
  return <article className="lc-net-pane lc-trace-article">
    <Status {...result}/>
    {data&&<>
      <div><small>{data.author}</small><h2>{data.title}</h2><p>{data.introduction}</p></div>
      {data.snapshot.nodes.map(n=><section key={n.id}>
        {n.title!==data.title&&<h3>{n.title}</h3>}
        {n.subtitle&&<small>{n.subtitle}</small>}
        <Reading body={n.content||n.summary||""}/>
      </section>)}
      {data.snapshot.edges.length>0&&<details>
        <summary>查看 {data.snapshot.edges.length} 条关系</summary>
        {data.snapshot.edges.map(e=><p key={e.id}>{titles.get(e.source)} → {titles.get(e.target)} {e.label&&" · "+e.label}</p>)}
      </details>}
    </>}
  </article>;
}

export function Traces(){
  const [tab,select]=useState("all"),[kind,filter]=useState("all");
  const [term,type]=useState(""),[q,search]=useState("");
  const [pages,move]=useState<string[]>([]);
  const [chosen,open]=useState("");
  const list=useRead<Page>({action:"traces",tab,kind,q,before:pages[pages.length-1]});
  const action=useAction();
  const next=list.data?.next;
  const current=list.data?.posts.find(p=>p.id===chosen);
  function mark(post:Post){
    void action.run(async send=>{
      await send({action:"bookmark",id:post.id,saved:!post.saved});
      if(tab==="saved"&&post.saved)open("");
      list.reload();
    });
  }
  const save=(p:Post)=><button className="lc-text" aria-pressed={p.saved} onClick={()=>mark(p)}
    disabled={action.busy||list.busy||!p.available&&!p.saved}>
    <Bookmark size={16} fill={p.saved?"currentColor":"none"}/>{p.saved?"已收藏":"收藏"} · {p.save_count}
  </button>;
  if(chosen)return <>
    <div className="lc-net-bar">
      <button className="lc-text" onClick={()=>open("")}><ArrowLeft size={16}/>返回广场</button>
      {current&&save(current)}
    </div>
    <Status {...action}/><Article id={chosen}/>
  </>;
  return <>
    <div className="lc-net-bar lc-net-filters">
      <nav aria-label="痕迹范围">{Object.entries(tabs).map(([key,label])=><button key={key} aria-pressed={tab===key}
        onClick={()=>{move([]);select(key);}}>{label}</button>)}</nav>
      <form onSubmit={e=>{e.preventDefault();move([]);search(term.trim());}}>
        <select aria-label="痕迹类型" value={kind} onChange={e=>{filter(e.target.value);move([]);}}>
          {Object.entries(kinds).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
        <input type="search" value={term} onChange={e=>type(e.target.value)} placeholder="搜索痕迹" aria-label="搜索痕迹" maxLength={120}/>
        <button className="primary-button inline"><Search size={15}/>搜索</button>
        <button className="lc-icon" type="button" onClick={list.reload} disabled={list.busy} aria-label="刷新痕迹"><RefreshCw size={15}/></button>
      </form>
    </div>
    <Status {...list}/><Status {...action}/>
    {list.data&&!list.data.posts.length&&<div className="lc-net-empty lc-net-pane"><Footprints size={30}/>
      {tab==="saved"?"还没有收藏的痕迹":tab==="mine"?"还没有发布的痕迹":"没有找到匹配的痕迹"}</div>}
    <div className="lc-trace-list">{list.data?.posts.map(p=><article key={p.id} className="lc-net-pane">
      <small>{kinds[p.kind]} · {p.author} · {date(p.created_at)}</small>
      <button className="lc-trace-open" disabled={!p.available} onClick={()=>open(p.id)}>
        <strong>{p.title}</strong><span>{p.introduction||p.excerpt}</span>
      </button>
      <div className="lc-net-bar">
        {p.available?<button className="lc-text" onClick={()=>open(p.id)}>查看详情<ChevronRight size={14}/></button>:
          <small>{p.status==="pending"?"审核中":p.review_reason||"暂不可查看"}</small>}
        {save(p)}
      </div>
    </article>)}</div>
    {(pages.length>0||next)&&<div className="lc-net-bar">
      <button className="lc-text" disabled={!pages.length} onClick={()=>move(p=>p.slice(0,-1))}><ChevronLeft size={14}/>上一页</button>
      <button className="lc-text" disabled={!next} onClick={()=>next&&move(p=>[...p,next])}>下一页<ChevronRight size={14}/></button>
    </div>}
  </>;
}
