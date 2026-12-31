import type {CSSProperties} from "react";
import {RoomByline,SpeakerGem} from "../../agentMarks";
import {localRecipients,localSpeaker} from "../../conversationMarks";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {ArrowDown,ArrowRight,ArrowUp,CornerUpLeft,LocateFixed,MessageCircleMore,RefreshCw,SendHorizontal,Unplug,X} from "lucide-react";
import {useMessagePage} from "./useMessagePage";
import {post} from "../../api";
import type {CanvasAccess} from "../../features/canvas-workspace";
import {intlLocale,t} from "../../i18n";
import {failure} from "../repository";
import type {Message,Room} from "./useRoom";
import {macRoom,useMacRequest} from "./macRequest";
import "./room.css";

const kinds:Record<string,string>={progress:"进展",question:"提问",answer:"回复",decision:"决定",blocked:"待协助",done:"已完成"};
const project=(path:string)=>path.split(/[\\/]/).filter(Boolean).pop()||path;
type Replies={room:Room;open:boolean;read:(sequence:number)=>void;pause:()=>void;go:(node?:string)=>void};
function ReplyBox({room,open,read,pause,go}:Replies){
  const [target,reply]=useState<Message>();
  const [draft,type]=useState("");
  const [sending,wait]=useState(false);
  const [error,report]=useState("");
  const input=useRef<HTMLTextAreaElement>(null);
  const page=useMessagePage(room,open,read);
  const writers=new Set(page.items.map(m=>m.sender));
  const key=useRef<{body:string;id:string}|undefined>(undefined);
  const send=async()=>{
    if(sending||!room.current||!draft.trim())return;
    const message={sender:t("我"),text:draft.trim(),to:target?.sender,kind:target?"answer":"progress",reply_to:target?.node};
    const body=JSON.stringify(message);
    if(key.current?.body!==body)key.current={body,id:crypto.randomUUID()};
    wait(true);report("");
    try{
      await post("/room",{action:"reply",binding_id:room.current.binding_id,message:{...message,event_id:key.current.id}});
      key.current=undefined;type("");reply(undefined);page.latest();
    }catch(e){report(failure(e));}
    finally{wait(false);}
  };
  return <>
    {(page.earlier||page.away)&&<div className="lc-talk-pages">
      {page.earlier&&<button type="button" onClick={()=>{pause();page.previous();}}><ArrowUp size={13}/>{t("较早消息")}</button>}
      {page.canAdvance&&<button type="button" onClick={page.next}>{t("较新消息")}</button>}
      {page.away&&<button type="button" onClick={page.latest}><ArrowDown size={13}/>{t("回到最新")}</button>}
    </div>}
    {page.error&&<p role="alert">{page.error}</p>}
    <div className="lc-talk-messages" role="log" ref={page.list} onScroll={page.scroll}>
      {!page.viewing&&!page.items.length&&<p>{t("发一条消息，或让已连接的会话在这里留下进展。")}</p>}
      {page.items.map(m=><article key={m.node} data-kind={m.kind} style={{"--speaker-color":localSpeaker(m.sender).color} as CSSProperties}>
        <div className="lc-talk-by"><RoomByline line={{from:localSpeaker(m.sender),to:localRecipients(m.to,writers)}}/>
          <time dateTime={new Date(m.sent).toISOString()} title={new Date(m.sent).toLocaleString(intlLocale())}>
            {new Date(m.sent).toLocaleTimeString(intlLocale(),{hour:"2-digit",minute:"2-digit"})}</time></div>
        <p>{m.text}{m.truncated?"…":""}</p>
        <footer>{m.reply_to&&m.kind!=="answer"&&<small>{t(kinds[m.kind]??"进展")}</small>}{m.reply_to
          ?<button className="lc-talk-parent" type="button" onClick={()=>go(m.reply_to)}>{t("查看上文")}</button>
          :<small>{t(kinds[m.kind]??"进展")}</small>}
          <button type="button" onClick={()=>go(m.node)}><LocateFixed size={14}/>{t("定位")}</button>
          <button type="button" disabled={sending} onClick={()=>{reply(m);input.current?.focus();}}><CornerUpLeft size={14}/>{t("回复")}</button>
        </footer>
      </article>)}
    </div>
    <form className="lc-talk-compose" onSubmit={e=>{e.preventDefault();void send();}}>
      {target&&<div><SpeakerGem person={localSpeaker(target.sender)}/><span>{t("回复 {0}",target.sender)}</span><button type="button" disabled={sending} aria-label={t("取消回复")} onClick={()=>reply(undefined)}><X size={14}/></button></div>}
      <textarea ref={input} rows={2} value={draft} onChange={e=>type(e.target.value)} disabled={sending} maxLength={2000}
        aria-label={t("在画布上留言")} placeholder={t("在画布上留言")} onKeyDown={e=>{
          if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();void send();}
        }}/>
      {error&&<p role="alert">{error}</p>}
      <div><small>{t(macRoom?"⌘ + Enter 发送":"Ctrl + Enter 发送")}</small><button type="submit" className="lc-talk-primary" disabled={!draft.trim()||sending}><SendHorizontal size={15}/>{t("发送")}</button></div>
    </form>
  </>;
}

type Props={room:Room;space:string;view:string;title:string;access:CanvasAccess|null;go:(node?:string)=>void};
export function RoomButton({room,space,view,title,access,go}:Props){
  const [open,toggle]=useState(false);
  const [error,report]=useState("");
  const [busy,wait]=useState(false);
  const [seen,mark]=useState(0);
  const [follow,track]=useState(false);
  const welcomed=useRef("");
  const panel=useRef<HTMLElement>(null);
  const close=useRef<HTMLButtonElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const current=room.current;
  const request=useMacRequest(room.enabled&&open&&!current,space,view);
  const invitations=macRoom&&!request.review?[]:room.requests;
  useEffect(()=>{
    if(!macRoom||!room.enabled)return;
    const end=()=>{toggle(false);report("");void room.refresh();};
    window.addEventListener("cg-room-ended",end);
    return ()=>window.removeEventListener("cg-room-ended",end);
  },[room.enabled,room.refresh]);
  const expiry=macRoom&&open&&!current?invitations[0]?.expires:undefined;
  useEffect(()=>{
    if(!expiry)return;
    const timer=window.setTimeout(()=>{
      request.clear();
      report(t("请求已过期。请让插件重新发起连接，再选择请求目录。"));
    },Math.max(0,expiry-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[expiry]);
  const selectRequest=async()=>{
    wait(true);report("");
    try{await request.choose(room.refresh);}
    catch(e){report(failure(e));}
    finally{wait(false);}
  };
  const last=room.items[room.items.length-1];
  const unread=room.items.filter(m=>m.seq>seen).length;
  useEffect(()=>{
    mark(0);
    track(!!current?.dedicated&&room.active);
  },[current?.binding_id,room.active]);
  // Follow only a ready canvas. Panning, typing or selecting on the canvas
  // gives control back to the reader, including during a pending update.
  useEffect(()=>{
    if(!follow||!room.active)return;
    const pause=(e:Event)=>{
      if(e.target instanceof Element&&!e.target.closest(".lc-talk,.lc-talk-trigger"))track(false);
    };
    const events=["wheel","pointerdown","keydown"];
    for(const name of events)document.addEventListener(name,pause,true);
    return ()=>{for(const name of events)document.removeEventListener(name,pause,true);};
  },[follow,room.active]);
  useEffect(()=>{
    if(!follow||!room.ready||!last||!access?.frame||access.canvasId!==view)return;
    const ids=last.reply_to?[last.reply_to,last.node]:[last.node];
    let timer=0;
    const frame=()=>{
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>{
        const rightBoundary=open?panel.current?.getBoundingClientRect().left:undefined;
        access.frame?.(ids,{avoidTools:true,rightBoundary});
      },80);
    };
    frame();
    window.addEventListener("resize",frame);
    return ()=>{window.clearTimeout(timer);window.removeEventListener("resize",frame);};
  },[follow,last?.node,last?.reply_to,access,view,open,room.ready]);
  useEffect(()=>{
    if(current?.dedicated&&room.active&&welcomed.current!==current.binding_id){
      welcomed.current=current.binding_id;
      if(window.matchMedia("(min-width:1100px)").matches)toggle(true);
    }
  },[current?.binding_id,room.active]);
  useEffect(()=>{if(!macRoom&&open&&!current)void room.refresh();},[open,room.refresh,!!current]);
  const collapse=()=>{toggle(false);trigger.current?.focus();};
  const invoke=async(body:Record<string,unknown>)=>{
    wait(true);report("");
    try{await room.control(body);}
    catch(e){
      report(failure(e));
      if(macRoom)request.clear();
      void room.refresh();
    }
    finally{wait(false);}
  };
  if(!room.enabled)return null;
  return <>
    <button type="button" ref={trigger} className="lc-talk-trigger" aria-expanded={open} aria-controls="lc-talk"
      data-linked={room.active} aria-label={t("会话协作")} title={last?last.sender+" · "+last.text.slice(0,90):t("会话协作")}
      onClick={()=>{if(!open)window.requestAnimationFrame(()=>close.current?.focus());toggle(v=>!v);}}>
      <MessageCircleMore size={17}/><span>{t("协作")}</span>{!open&&unread>0&&<b>{unread}</b>}
    </button>
    {createPortal(<aside id="lc-talk" ref={panel} className="lc-talk" hidden={!open} aria-label={t("会话协作")}
      onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape"&&!e.nativeEvent.isComposing)collapse();}}>
      <header><h2>{t("会话协作")}</h2>
        {room.active&&<label><input type="checkbox" checked={follow} onChange={e=>track(e.target.checked)}/>{t("跟随新消息")}</label>}
        {!macRoom&&!current&&<button type="button" aria-label={t("刷新项目请求")} title={t("刷新项目请求")} onClick={()=>void room.refresh()}><RefreshCw size={16}/></button>}
        <button type="button" ref={close} aria-label={t("关闭")} onClick={collapse}><X size={18}/></button>
      </header>
      {(error||room.error)&&<p role="alert">{error||room.error}</p>}
      {current?<><div className="lc-talk-scope">
        <div><b title={current.workspace}>{project(current.workspace)}</b><small>{current.write?t("可协作"):t("只读")}</small></div>
        <button type="button" disabled={busy} onClick={()=>void invoke({action:"disconnect",binding_id:current.binding_id})}><Unplug size={14}/>{t("断开")}</button>
      </div>
      {room.active?<ReplyBox key={current.binding_id} room={room} open={open} read={mark} pause={()=>track(false)}
        go={node=>{track(false);collapse();go(node);}}/>:
        <div className="lc-talk-invite"><p>{t("已连接到另一张画布。")}</p><button type="button" onClick={()=>{collapse();go();}}>{t("前往协作画布")}<ArrowRight size={16}/></button></div>}
      </>:<div className="lc-talk-invite">
        <strong>{title}</strong>
        {invitations.length===0?<><p>{t("在 Codex 或 DeepSeek Harness 中说")}</p>
          <blockquote>{t("用 Co-Growth 连接我打开的本地画布。")}</blockquote>
          {macRoom?<p>{t("复制插件给出的请求目录。选择文件夹时按 ⇧⌘G，粘贴目录并按回车。")}</p>:
            <p>{t("发起请求后，点上方刷新，选择要连接的项目。")}</p>}</>:
          <><p>{t("仅允许所选项目的会话读取这张画布的文字和关系。允许协作后，还能发消息、添加卡片和连线、修改独立节点。")}</p>
          <p>{t("会话可能把读到的内容交给你选用的模型。请先确认这张画布可以共享。")}</p>
          {invitations.map(r=><section key={r.binding_id}>
            <b>{project(r.workspace)}</b><small>{r.workspace}</small>
            <div>{[false,true].map(write=><button type="button" key={String(write)} disabled={busy}
              className={write?"lc-talk-primary":""}
              onClick={()=>void invoke({action:"connect",key:r.key,binding_id:r.binding_id,space,view,write})}>{write?t("允许协作"):t("只读")}</button>)}</div>
          </section>)}</>}
        {macRoom&&<button type="button" className="lc-talk-picker" disabled={busy}
          onClick={()=>void selectRequest()}>{t(invitations.length?"选择其他请求目录…":"选择请求目录…")}</button>}
        <small>{t(macRoom?"断开、退出账号或关闭窗口后，连接失效。已有卡片会保留。":"仅限本机。断开、退出账号或关闭本地版后，连接失效。已有卡片会保留。")}</small>
      </div>}
    </aside>,document.body)}
  </>;
}
