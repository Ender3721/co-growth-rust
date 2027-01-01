import {t} from "../../i18n";
import {useContext,useEffect,useRef,useState} from "react";
import {Check,Copy,MessageCircle,RefreshCw,Send,UserRoundPlus} from "lucide-react";
import {GemArtwork} from "../../PersonalGem";
import type {GemSnapshot} from "../../personalGemTypes";
import {FriendShare,ReceivedItem} from "./FriendShare";
import {Connection,date,useAction,useRead,type FriendSource} from "./service";
import {Status} from "./Status";

type Relation={gem?:GemSnapshot;id:string;name:string;status:string;version:number;incoming:boolean;can_chat:boolean;has_history:boolean;unread:number};
type Directory={gem?:GemSnapshot;code:string;user_id:string;relations:Relation[]};
type ChatMessage={id:string;sender_id:string;client_id:string;body:string;created_at:string;items?:{title:string;kind:string;size?:number|null}[]};
type Thread={messages:ChatMessage[];can_chat:boolean;more:boolean};
type Draft={body:string;client:string;source?:FriendSource};
function merge(prior:ChatMessage[],recent:ChatMessage[]){
  const latest=new Map(prior.map(m=>[m.id,m]));
  for(const m of recent)latest.set(m.id,m);
  return [...latest.values()].sort((a,b)=>a.id.length-b.id.length||a.id.localeCompare(b.id));
}
type ChatProps={friend:Relation;me:string;draft?:Draft;setDraft:(d?:Draft)=>void;refresh:()=>void};

function Chat({friend,me,draft,setDraft,refresh}:ChatProps){
  const {id}=friend;
  const [after,cursor]=useState<string>();
  const result=useRead<Thread>({action:"messages",id,after},3000);
  const [canSend,setCanSend]=useState(false);
  const sticky=useRef(true);
  const log=useRef<HTMLDivElement>(null);
  const history=useAction(),out=useAction(),read=useAction();
  const [older,keep]=useState<ChatMessage[]>([]);
  const [more,hasMore]=useState<boolean>();
  const [messages,list]=useState<ChatMessage[]>([]);
  const last=messages[messages.length-1];
  const offline=useContext(Connection)!.offline;
  useEffect(()=>{
    if(!result.data)return;
    const recent=result.data.messages;
    setCanSend(result.data.can_chat);
    if(!after)hasMore(result.data.more);
    if(recent.length){
      list(prior=>merge(prior,recent));
      cursor(recent[recent.length-1].id);
    }
  },[result.data]);
  useEffect(()=>{
    if(last&&sticky.current&&log.current)log.current.scrollTop=log.current.scrollHeight;
  },[last?.id]);
  const through=useRef("");
  useEffect(()=>{
    if(!last||offline||!friend.unread||read.busy||through.current===last.id||document.hidden||!sticky.current||!document.hasFocus())return;
    void read.run(async send=>{await send({action:"read",id,through:last.id});through.current=last.id;refresh();});
  },[last?.id,friend.unread,offline,result.data]);
  const before=older[0]?.id??messages[0]?.id;
  function loadOlder(){
    if(!before)return;
    void history.run(async send=>{
      const page=await send<Thread>({action:"messages",id,before});
      const previous=log.current?.scrollHeight||0;
      sticky.current=false;
      keep(p=>merge(p,page.messages));hasMore(page.more);
      requestAnimationFrame(()=>{if(log.current)log.current.scrollTop+=log.current.scrollHeight-previous;});
    });
  }
  const workspace=useContext(Connection)!.workspaceAccess;
  const ready=(draft?.body.trim()||draft?.source)&&(!draft?.source||workspace);
  function edit(change:Partial<Draft>){
    out.clear();setDraft({body:"",...draft,...change,client:crypto.randomUUID()});
  }
  function submit(){
    if(!draft||!ready||!friend.can_chat||!canSend)return;
    void out.run(async send=>{
      const {body,client,source}=draft;
      const {message}=await send<{message:ChatMessage}>({action:"send",id,body,client,source:source&&{id:source.id,kind:source.kind}});
      sticky.current=true;list(p=>merge(p,[message]));
      setDraft();refresh();result.reload();
    });
  }
  return <article className="lc-net-pane lc-conversation">
    <div className="lc-net-bar"><h3><GemArtwork gem={friend.gem} size={36}/>{friend.name}</h3>
      <button className="lc-icon" aria-label={t("刷新消息")} onClick={result.reload} disabled={result.busy}><RefreshCw size={16}/></button></div>
    <div ref={log} onScroll={e=>{const el=e.currentTarget;sticky.current=el.scrollHeight-el.clientHeight-el.scrollTop<32;}} className="lc-messages" role="log" aria-label={t("消息记录")}>
      <Status {...result} data={messages.length?messages:result.data}/><Status {...history}/>
      {more&&<button className="lc-text" disabled={history.busy} onClick={loadOlder}>{t("查看更早的消息")}</button>}
      {result.data&&!messages.length&&<p className="lc-net-note">{t("还没有聊天记录")}</p>}
      {merge(older,messages).map(m=><div key={m.id} className="lc-message" data-me={m.sender_id===me}>
        <small>{m.sender_id===me?t("我"):friend.name} · {date(m.created_at)}</small>
        {m.body&&<p>{m.body}</p>}
        {m.items?.map((item,i)=><ReceivedItem key={i} id={id} message={m.id} index={i} title={item.title} kind={item.kind} size={item.size}/>)}
      </div>)}
    </div>
    <Status {...out}/>
    {friend.can_chat&&canSend?<form className="lc-net-compose" onSubmit={e=>{e.preventDefault();submit();}}>
      <FriendShare source={draft?.source} change={source=>edit({source})} busy={out.busy}/>
      {!workspace&&draft?.source&&<button type="button" className="lc-text" onClick={()=>edit({source:undefined})}>{t("授权已撤回，移除待发内容")}</button>}
      <textarea aria-label={t("消息")} disabled={out.busy} value={draft?.body??""} rows={3} maxLength={4000}
        placeholder={t("输入消息，Ctrl + Enter 发送")} onKeyDown={e=>{
          if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();submit();}
        }} onChange={e=>edit({body:e.target.value})}/>
      <button className="primary-button inline" disabled={!ready||out.busy}><Send size={16}/>{out.busy?t("正在发送…"):t("发送")}</button>
    </form>:result.data&&<p className="lc-net-note">{t("当前只能查看历史记录。")}</p>}
  </article>;
}

export function Friends(){
  const account=useContext(Connection)!;
  const directory=useRead<Directory>({action:"friends",includeGem:account.workspaceAccess},10000);
  const [filter,search]=useState("");
  const [tab,switchTab]=useState<"friends"|"requests">("friends");
  const action=useAction();
  const [code,edit]=useState(""),[notice,tell]=useState("");
  const [chosen,open]=useState("");
  const [drafts,save]=useState<Record<string,Draft|undefined>>({});
  const relations=directory.data?.relations??[];
  const pending=relations.filter(f=>f.status==="pending");
  const friends=relations.filter(f=>f.has_history||f.can_chat);
  const friend=friends.find(f=>f.id===chosen);
  function respond(f:Relation,decision:"accept"|"decline"|"cancel"){
    void action.run(async send=>{
      await send({action:"respond",id:f.id,version:f.version,decision});
      if(decision==="accept"){open(f.id);switchTab("friends");}
      tell(decision==="accept"?t("已接受好友申请"):decision==="decline"?t("已拒绝好友申请"):t("已取消申请"));
      directory.reload();
    });
  }
  return <div className="lc-friends">
    {directory.data&&<header className="lc-net-pane lc-friend-header">
      {account.workspaceAccess&&<div><small>{t("我的宝石")}</small><GemArtwork gem={directory.data.gem} size={56}/></div>}
      <div><small>{t("好友的宝石")}</small><div className="lc-gem-shelf">
        {friends.filter(f=>f.can_chat).slice(0,12).map(f=><button type="button" key={f.id} title={f.name}
          aria-label={t("与 {0} 聊天",f.name)} onClick={()=>{open(f.id);switchTab("friends");}}><GemArtwork gem={f.gem} size={42}/></button>)}
        {!friends.some(f=>f.can_chat)&&<GemArtwork size={42}/>}
      </div></div>
      <div className="lc-friend-code"><small>{t("我的好友码")}</small><strong>{directory.data.code}</strong>
        <button className="lc-icon" title={t("复制好友码")} aria-label={t("复制好友码")} onClick={()=>void (navigator.clipboard?.writeText(directory.data!.code)??Promise.reject())
          .then(()=>tell(t("已复制好友码")),()=>tell(t("请手动复制好友码")))}><Copy size={17}/></button></div>
    </header>}
    <div className="lc-net-split">
    <section className="lc-net-pane">
      <div className="lc-net-bar"><h3>{t("联系人")}</h3><button className="lc-icon" aria-label={t("刷新好友")} onClick={directory.reload} disabled={directory.busy}><RefreshCw size={16}/></button></div>
      <Status {...directory}/>
      {directory.data&&<>
        <form className="lc-net-bar" onSubmit={e=>{
          e.preventDefault();void action.run(async send=>{
            await send({action:"requestFriend",code:code.trim()});edit("");tell(t("已提交好友申请"));switchTab("requests");directory.reload();
          });
        }}>
          <input aria-label={t("对方的好友码")} value={code} onChange={e=>{edit(e.target.value.toUpperCase());tell("");action.clear();}}
            placeholder={t("输入对方的好友码")} maxLength={12} disabled={action.busy}/>
          <button className="primary-button inline" disabled={action.busy||!/^[0-9a-f]{12}$/i.test(code)}><UserRoundPlus size={15}/>{t("申请")}</button>
        </form>
        <Status {...action}/>{notice&&<p className="lc-net-note" role="status">{notice}</p>}
        <nav className="lc-contact-tabs" aria-label={t("好友分类")}>
          <button type="button" aria-pressed={tab==="friends"} onClick={()=>switchTab("friends")}>{t("我的好友")}</button>
          <button type="button" aria-pressed={tab==="requests"} onClick={()=>switchTab("requests")}>{t("好友申请")}{pending.length?" ("+pending.length+")":""}</button>
        </nav>
        {tab==="requests"&&!pending.length&&<small>{t("暂无好友申请")}</small>}
        {tab==="requests"&&pending.map(f=><div className="lc-net-bar" key={f.id}><span>{f.name}</span>
          {f.incoming?<><button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"accept")}><Check size={14}/>{t("接受")}</button>
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"decline")}>{t("拒绝")}</button></>:
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"cancel")}>{t("取消申请")}</button>}</div>)}
        {tab==="friends"&&<>
        <input type="search" value={filter} aria-label={t("搜索好友")} placeholder={t("搜索好友")} onChange={e=>search(e.target.value)}/>
        <div className="lc-net-list lc-contact-list">
          {friends.filter(f=>f.name.toLowerCase().includes(filter.trim().toLowerCase())).map(f=><button key={f.id} aria-pressed={f.id===chosen} onClick={()=>open(f.id)}>
            <GemArtwork gem={f.gem} size={32}/><strong>{f.name}</strong>{!!f.unread&&<b>{t("{0} 条未读",f.unread)}</b>}
            {(drafts[f.id]?.body||drafts[f.id]?.source)&&<small>{t("有草稿")}</small>}{!f.can_chat&&<small>{t("历史记录")}</small>}</button>)}
          {!friends.length&&<p className="lc-net-note">{t("还没有联系人。交换好友码后即可添加好友。")}</p>}
        </div></>}
      </>}
    </section>
    {friend&&directory.data?<Chat key={friend.id} friend={friend} me={directory.data.user_id} refresh={directory.reload}
      draft={drafts[friend.id]} setDraft={draft=>save(p=>({...p,[friend.id]:draft}))}/>:
      <div className="lc-net-pane lc-net-empty"><MessageCircle size={30}/><h3>{t("选择好友查看消息")}</h3></div>}
    </div>
  </div>;
}
