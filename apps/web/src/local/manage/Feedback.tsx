import {useCallback,useEffect,useRef,useState} from "react";
import {Check,ChevronLeft,ChevronRight,ImagePlus,RefreshCw,X} from "lucide-react";
import {
  feedbackLimits,feedbackImageTypes,feedbackRequest,feedbackReceipt,feedbackPage,feedbackDetail,feedbackVerification,
  type FeedbackDetail,type FeedbackEnvironment
} from "@co-growth/contracts/product-feedback";
import {getUiLanguage,intlLocale,t} from "../../i18n";
import {runtimeRepo} from "../runtime";
import {Status,Tabs,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";

const statuses={pending:"处理中",done:"等待验证",confirmed:"已确认"};
const events={done:"已处理",pending:"重新处理",delete:"已删除",restore:"已恢复",confirm:"已确认",reopen:"问题仍在"};
const date=(at:string)=>new Date(at).toLocaleString(intlLocale());
const fileTypes:readonly string[]=feedbackImageTypes;
function imagesFrom(files:File[],count:number){
  if(count+files.length>feedbackLimits.screenshots)throw Error(t("一次最多添加 9 张截图。"));
  if(files.some(f=>!fileTypes.includes(f.type)||!f.size||f.size>feedbackLimits.imageBytes))throw Error(t("请选取不超过 4 MB 的 PNG、JPEG 或 WebP 图片。"));
  return Promise.all(files.map(f=>new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error(t("图片读取失败")));
    reader.onload=()=>resolve(String(reader.result));
    reader.readAsDataURL(f);
  })));
}
export function Images({values,remove}:{values:string[];remove?:(i:number)=>void}){
  const [expanded,select]=useState(-1);
  if(!values.length)return null;
  return <div className="mg-shots">
    {values.map((url,i)=><div key={i} data-large={expanded===i}>
      <button type="button" aria-pressed={expanded===i} onClick={()=>select(expanded===i?-1:i)}>
        <img src={url} loading="lazy" alt={t("截图 {0}",i+1)}/></button>
      {remove&&<button type="button" onClick={()=>remove(i)} aria-label={t("移除截图 {0}",i+1)}><X size={14}/></button>}
    </div>)}
  </div>;
}
function Write({previous,done,mark}:{previous?:FeedbackDetail;done:(id:string)=>void;mark:(v:boolean)=>void}){
  const [message,set]=useState(""),[screenshots,update]=useState<string[]>([]);
  const [request,rotate]=useState(()=>crypto.randomUUID()),[reading,wait]=useState(false),[error,warn]=useState("");
  const [attach,ask]=useState(false);
  const submit=useSubmit(),pick=useRef<HTMLInputElement>(null);
  const dirty=!!message||!!screenshots.length;
  const environment=useRef<FeedbackEnvironment|null>(null);
  useDraft(dirty);
  useEffect(()=>{mark(dirty);return()=>mark(false);},[dirty,mark]);
  const blocked=reading||submit.busy;
  function changed(){rotate(crypto.randomUUID());environment.current=null;submit.clear();warn("");}
  async function add(files:File[]){
    if(!files.length||blocked)return;
    wait(true);
    try{const next=await imagesFrom(files,screenshots.length);changed();update(old=>[...old,...next]);}
    catch(e){warn(e instanceof Error?e.message:t("图片读取失败"));}finally{wait(false);}
  }
  return <form className="mg-stack" onSubmit={e=>{
    e.preventDefault();
    if(blocked||!message.trim()&&!screenshots.length)return;
    void submit.run(async call=>{
      if(previous){
        const body=feedbackVerification.parse({request_id:request,action:"reopen",version:previous.version,note:message,screenshots});
        await call({action:"verifyFeedback",id:previous.id,body});done(previous.id);
      }else{
        if(attach&&!environment.current){
          const {appVersion}=await runtimeRepo().read();
          environment.current={platform:"Co-Growth Local",app_version:appVersion,language:getUiLanguage(),viewport:{width:window.innerWidth,height:window.innerHeight}};
        }
        const body=feedbackRequest.parse({request_id:request,message,screenshots,environment:attach?environment.current:undefined});
        done(feedbackReceipt.parse(await call({action:"feedback",body})).id);
      }
    });
  }}>
    <label>{t(previous?"问题还在哪一步出现？":"遇到了什么问题？")}
      <textarea value={message} rows={6} maxLength={feedbackLimits.text} disabled={blocked} onChange={e=>{set(e.target.value);changed();}}
        placeholder={t("描述操作步骤、实际结果和期望的结果。")} onPaste={e=>{
          const images=Array.from(e.clipboardData.files).filter(v=>v.type.startsWith("image/"));
          if(images.length){e.preventDefault();void add(images);}
        }}/>
    </label>
    <div className="mg-between">
      <input type="file" ref={pick} hidden accept={fileTypes.join(",")} multiple onChange={e=>{void add(Array.from(e.target.files||[]));e.target.value="";}}/>
      <button type="button" disabled={blocked||screenshots.length>=feedbackLimits.screenshots} onClick={()=>pick.current?.click()}>
        <ImagePlus size={15}/>{t("附加截图")} {screenshots.length}/9</button>
      <small>{message.length}/{feedbackLimits.text}</small>
    </div>
    <Images values={screenshots} remove={blocked?undefined:i=>{update(screenshots.filter((_,k)=>k!==i));changed();}}/>
    {!previous&&<label className="mg-check"><input type="checkbox" disabled={blocked} checked={attach} onChange={e=>{ask(e.target.checked);changed();}}/>
      {t("附上应用版本、语言和窗口大小，帮助复现问题")}</label>}
    <p className="mg-note">{t("反馈会发送给项目维护者。请先遮住密码、密钥和私人内容。每张截图最多 4 MB。")}</p>
    <Status error={error}/><Status {...submit}/>
    <div className="mg-row mg-end"><button className="mg-primary" disabled={blocked||(!message.trim()&&!screenshots.length)}>
      {t(previous?"补充并重新打开":"提交反馈")}</button></div>
  </form>;
}
function Detail({id,back,mark}:{id:string;back:()=>void;mark:(v:boolean)=>void}){
  const read=useRemote<unknown>({action:"feedbackDetail",id});
  const data=feedbackDetail.safeParse(read.data).data;
  const [write,open]=useState(false),submit=useSubmit();
  const [request]=useState(()=>crypto.randomUUID());
  return <>
    <div className="mg-between"><button onClick={back}><ChevronLeft size={14}/>{t("返回我的反馈")}</button>
      <button disabled={read.busy||write||submit.busy} onClick={read.reload}><RefreshCw size={15}/>{t("刷新")}</button></div>
    <Status {...read}/>
    {data&&<>
      <div className="mg-between"><b>{t(statuses[data.status])}</b><small>{date(data.submitted_at)}</small></div>
      <p className="mg-wrap">{data.message}</p><Images values={data.screenshots}/>
      {data.history.map(e=><section key={e.version} className="mg-entry">
        <strong>{t(events[e.action])} {e.release}</strong>
        <small>{date(e.at)} · {e.actor}</small>
        {e.note&&<p className="mg-wrap">{e.note}</p>}
        <Images values={e.screenshots}/>
      </section>)}
      {!data.deleted&&data.status==="done"&&(write?<Write previous={data} mark={mark} done={()=>{open(false);read.reload();}}/>:
        <div className="mg-row">
          <button disabled={submit.busy||read.busy} className="mg-primary" onClick={()=>submit.run(async call=>{
            await call({action:"verifyFeedback",id,body:feedbackVerification.parse({action:"confirm",version:data.version,request_id:request})});
            read.reload();return t("已确认修复");
          })}><Check size={15}/>{t("确认已解决")}</button>
          <button disabled={submit.busy||read.busy} onClick={()=>open(true)}>{t("问题仍在")}</button>
        </div>)}
      <Status {...submit}/>
    </>}
    {read.data&&!data&&<p role="alert">{t("无法读取反馈详情。")}</p>}
  </>;
}
function Mine({choose}:{choose:(id:string)=>void}){
  const [stack,pages]=useState<Record<string,string>[]>([{}]);
  const read=useRemote<unknown>({action:"feedbackList",query:stack[stack.length-1]});
  const list=feedbackPage.safeParse(read.data).data;
  return <>
    <div className="mg-between"><h3>{t("我的反馈")}</h3>
      <button disabled={read.busy} onClick={read.reload}><RefreshCw size={15}/>{t("刷新")}</button></div>
    <Status {...read}/>
    {list&&!list.items.length&&<p>{t("暂无反馈记录")}</p>}
    {list?.items.map(item=><button className="mg-feedback-item" key={item.id} onClick={()=>choose(item.id)}>
      <span><b>{item.preview||t("截图反馈")}</b><br/><small>{date(item.submitted_at)} · {t(statuses[item.status])}</small></span><ChevronRight size={16}/>
    </button>)}
    <div className="mg-row">
      {stack.length>1&&<button onClick={()=>pages(stack.slice(0,-1))}>{t("上一页")}</button>}
      {list?.next&&<button onClick={()=>pages([...stack,{before:list.next!,...(list.next_rank===null?{}:{rank:String(list.next_rank)})}])}>{t("下一页")}</button>}
    </div>
  </>;
}
export default function Feedback(){
  const [tab,set]=useState<"create"|"mine">("create"),[id,choose]=useState(""),[dirty,change]=useState(false);
  const mark=useCallback((v:boolean)=>change(v),[]);
  function open(next:typeof tab){
    if(dirty&&!confirm(t("放弃未保存的修改？")))return;
    choose("");set(next);
  }
  return <>
    <Tabs value={tab} labels={{create:"填写反馈",mine:"我的反馈"}} change={open}/>
    {tab==="create"?<Write mark={mark} done={value=>{set("mine");choose(value);}}/>:
      id?<Detail key={id} id={id} mark={mark} back={()=>open("mine")}/>:<Mine choose={choose}/>}
  </>;
}
