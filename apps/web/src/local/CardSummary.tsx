import {useEffect,useRef,useState} from "react";
import {Braces,FileText,Image as Picture,LockKeyhole} from "lucide-react";
import {intlLocale,t} from "../i18n";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {safeImageUrl} from "../inlineImages";
import type {Repository} from "./repository";
import {snippet} from "./snippet";

function Cover({item,name,repo}:{item:ProjectSummary;name:string;repo:Repository}){
  const target=useRef<HTMLDivElement>(null);
  const [src,show]=useState("");
  const embedded=item.image?.embedded;
  useEffect(()=>{
    show("");
    if(!embedded||!target.current)return;
    const controller=new AbortController();
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      void repo.document(item.id,controller.signal).then(doc=>{
        if(controller.signal.aborted||doc.kind!=="card"||doc.version!==item.version)return;
        const image=doc.nodes[0].media?.find(m=>m.kind==="image"&&/^data:image\//i.test(m.url));
        if(image&&image.url.length<=16*1024*1024+128)show(safeImageUrl(image.url));
      }).catch(()=>{/* A missing attachment must never prevent opening the card. */});
    },{rootMargin:"120px"});
    observer.observe(target.current);
    return ()=>{observer.disconnect();controller.abort();};
  },[item.id,item.version,repo,embedded]);
  return <div className="lc-card-cover" ref={target}>
    {src?<img alt={name} src={src} loading="lazy" decoding="async" onError={()=>show("")}/>:
      <><Picture size={26}/><span>{embedded?t("图片附件"):t("图片未保存到本机")}</span></>}
  </div>;
}

// A label for lists, action buttons and the reader only. Never rename the stored object.
export function cardLabel(item:ProjectSummary){
  const original=item.title.trim();
  if(item.privacyLocked)return original&&original!=="未命名卡片"?original:t("加锁卡片");
  if(original&&original!=="未命名卡片")return original;
  const {image,code,language,body}=snippet(item.excerpt??"");
  const name=snippet(item.image?.name||image).body;
  const first=body.split("\n")[0].replace(/^[-*] /,"");
  const symbol=code?body.match(/^(?:export |async )?(?:def|class|function|fn|const|let)\s+([\w$]+)/m)?.[1]:undefined;
  const codeTitle=symbol||(language?language+" 代码":/^from [\w.]+ import /.test(first)?"Python 代码":"代码片段");
  return name||(code?codeTitle:Array.from(first).slice(0,72).join(""))||(image||item.image?"图片卡片":"未命名卡片");
}

export function CardSummary({item,repo,collapsed,type,mastery}:{
  item:ProjectSummary;repo:Repository;collapsed?:boolean;type?:string;mastery?:number;
}){
  const {image,code,language,body}=snippet(item.excerpt??"");
  const name=snippet(item.image?.name||image).body;
  const photo=!!image||!!item.image;
  const Icon=item.privacyLocked?LockKeyhole:photo?Picture:code?Braces:FileText;
  const label=item.privacyLocked?t("隐私已锁"):type??(photo?t("图片"):code?(language||t("代码")):t("卡片"));
  const title=item.title,first=body.split("\n")[0];
  const text=!code&&title===first.replace(/^[-*] /,"")?body.slice(first.length).trim():body;
  return <div className="lc-card-summary">
    <div className="lc-card-meta">
      <span title={label}><Icon size={15}/>{(type||item.privacyLocked||photo||code)&&label}</span>
      {item.updated>0&&<time dateTime={new Date(item.updated).toISOString()} title={new Date(item.updated).toLocaleString()}>
        {new Date(item.updated).toLocaleDateString(intlLocale(),{...(new Date(item.updated).getFullYear()===new Date().getFullYear()?{}:{year:"numeric"}),month:"short",day:"numeric"})}
      </time>}
    </div>
    <h3 title={title}>{title}</h3>
    {!collapsed&&!item.privacyLocked&&mastery!=null&&<div className="lc-card-progress">
      <span>{t("熟练度 {0}%",mastery)}</span><i><b style={{width:Math.max(0,Math.min(100,mastery))+"%"}}/></i>
    </div>}
    {!collapsed&&<div className={"lc-card-body"+(photo&&text?" with-image":"")}>
      {!item.privacyLocked&&photo&&<Cover item={item} name={name||title} repo={repo}/>}
      {item.privacyLocked?<p className="lc-card-blank">{t(item.viewProtected?"联网验证查看密钥后可阅读。":"打开卡片查看正文")}</p>:code?<pre><code>{text}</code></pre>:text?<p>{text}</p>:!photo&&!body&&
        <p className="lc-card-blank">{t("暂无正文")}</p>}
    </div>}
  </div>;
}
