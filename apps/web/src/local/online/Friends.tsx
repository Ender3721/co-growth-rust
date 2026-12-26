import {useContext,useEffect,useRef,useState} from "react";
import {Check,Copy,MessageCircle,RefreshCw,Send,UserRoundPlus} from "lucide-react";
import {Connection,date,useAction,useRead} from "./service";
import {Status} from "./Status";

type Relation={id:string;name:string;status:string;version:number;incoming:boolean;can_chat:boolean;has_history:boolean;unread:number};
type Directory={code:string;user_id:string;relations:Relation[]};
type ChatMessage={id:string;sender_id:string;client_id:string;body:string;created_at:string;items?:{title:string;kind:string}[]};
type Thread={messages:ChatMessage[];can_chat:boolean;more:boolean};
type Draft={body:string;client:string};
type ChatProps={friend:Relation;me:string;draft?:Draft;setDraft:(d?:Draft)=>void;refresh:()=>void};

function Chat({friend,me,draft,setDraft,refresh}:ChatProps){
  const {id}=friend;
  const result=useRead<Thread>({action:"messages",id},7000);
  const history=useAction(),out=useAction(),read=useAction();
  const [older,keep]=useState<ChatMessage[]>([]);
  const [more,hasMore]=useState<boolean>();
  const [messages,list]=useState<ChatMessage[]>([]);
  const bottom=useRef<HTMLDivElement>(null);
  const last=messages[messages.length-1];
  const offline=useContext(Connection)!.offline;
  useEffect(()=>{
    if(!result.data)return;
    const recent=result.data.messages;
    list(prior=>{
      const latest=new Map(prior.map(m=>[m.id,m]));
      for(const m of recent)latest.set(m.id,m);
      return [...latest.values()];
    });
  },[result.data]);
  useEffect(()=>{
    if(last)bottom.current?.scrollIntoView({block:"nearest"});
  },[last?.id]);
  const through=useRef("");
  useEffect(()=>{
    if(!last||offline||!friend.unread||read.busy||through.current===last.id||document.hidden)return;
    through.current=last.id;
    void read.run(async send=>{await send({action:"read",id,through:last.id});refresh();});
  },[last?.id,friend.unread,offline,read.busy,result.data]);
  const before=older[0]?.id??messages[0]?.id;
  function loadOlder(){
    if(!before)return;
    void history.run(async send=>{
      const page=await send<Thread>({action:"messages",id,before});
      keep(p=>[...page.messages,...p]);hasMore(page.more);
    });
  }
  function submit(){
    if(!draft?.body.trim()||!friend.can_chat||!result.data?.can_chat)return;
    void out.run(async send=>{
      const {message}=await send<{message:ChatMessage}>({action:"send",id,...draft});
      list(p=>p.some(m=>m.id===message.id)?p:[...p,message]);
      setDraft();refresh();result.reload();
    });
  }
  return <article className="lc-net-pane lc-conversation">
    <div className="lc-net-bar"><h3>{friend.name}</h3>
      <button className="lc-icon" aria-label="刷新消息" onClick={result.reload} disabled={result.busy}><RefreshCw size={16}/></button></div>
    <div className="lc-messages" role="log" aria-label="消息记录">
      <Status {...result}/><Status {...history}/>
      {(more??result.data?.more)&&<button className="lc-text" disabled={history.busy} onClick={loadOlder}>查看更早的消息</button>}
      {result.data&&!messages.length&&<p className="lc-net-note">还没有聊天记录</p>}
      {[...older,...messages].map(m=><div key={m.id} className="lc-message" data-me={m.sender_id===me}>
        <small>{m.sender_id===me?"我":friend.name} · {date(m.created_at)}</small>
        {m.body&&<p>{m.body}</p>}
        {m.items?.map((item,i)=><p key={i}>{item.title} · 附件请在网页版查看</p>)}
      </div>)}
      <div ref={bottom}/>
    </div>
    <Status {...out}/>
    {friend.can_chat&&result.data?.can_chat?<form className="lc-net-compose" onSubmit={e=>{e.preventDefault();submit();}}>
      <textarea aria-label="消息" disabled={out.busy} value={draft?.body??""} rows={3} maxLength={4000}
        placeholder="输入消息，Ctrl + Enter 发送" onKeyDown={e=>{
          if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();submit();}
        }} onChange={e=>{out.clear();setDraft({client:crypto.randomUUID(),body:e.target.value});}}/>
      <button className="primary-button inline" disabled={!draft?.body.trim()||out.busy}><Send size={16}/>{out.busy?"正在发送…":"发送"}</button>
    </form>:result.data&&<p className="lc-net-note">当前只能查看历史记录。</p>}
  </article>;
}

export function Friends(){
  const directory=useRead<Directory>({action:"friends"},20000);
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
      if(decision==="accept")open(f.id);
      tell(decision==="accept"?"已接受好友申请":decision==="decline"?"已拒绝好友申请":"已取消申请");
      directory.reload();
    });
  }
  return <div className="lc-net-split">
    <section className="lc-net-pane">
      <div className="lc-net-bar"><h3>联系人</h3><button className="lc-icon" aria-label="刷新好友" onClick={directory.reload} disabled={directory.busy}><RefreshCw size={16}/></button></div>
      <Status {...directory}/>
      {directory.data&&<>
        <div className="lc-net-bar"><small>我的好友码</small><button className="lc-text" title="复制好友码"
          onClick={()=>void navigator.clipboard?.writeText(directory.data!.code).then(()=>tell("已复制好友码"),()=>tell("请手动复制好友码"))}>
          {directory.data.code}<Copy size={14}/></button></div>
        <form className="lc-net-bar" onSubmit={e=>{
          e.preventDefault();void action.run(async send=>{
            await send({action:"requestFriend",code:code.trim()});edit("");tell("已提交好友申请");directory.reload();
          });
        }}>
          <input aria-label="对方的好友码" value={code} onChange={e=>{edit(e.target.value.toUpperCase());tell("");action.clear();}}
            placeholder="输入对方的好友码" maxLength={12} disabled={action.busy}/>
          <button className="primary-button inline" disabled={action.busy||!/^[0-9a-f]{12}$/i.test(code)}><UserRoundPlus size={15}/>申请</button>
        </form>
        <Status {...action}/>{notice&&<p className="lc-net-note" role="status">{notice}</p>}
        {pending.length>0&&<h4>好友申请</h4>}
        {pending.map(f=><div className="lc-net-bar" key={f.id}><span>{f.name}</span>
          {f.incoming?<><button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"accept")}><Check size={14}/>接受</button>
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"decline")}>拒绝</button></>:
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"cancel")}>取消申请</button>}</div>)}
        <div className="lc-net-list">
          {friends.map(f=><button key={f.id} aria-pressed={f.id===chosen} onClick={()=>open(f.id)}>
            <strong>{f.name}</strong>{!!f.unread&&<b>{f.unread} 条未读</b>}
            {drafts[f.id]?.body&&<small>有草稿</small>}{!f.can_chat&&<small>历史记录</small>}</button>)}
          {!friends.length&&<p className="lc-net-note">还没有联系人。交换好友码后即可添加好友。</p>}
        </div>
      </>}
    </section>
    {friend&&directory.data?<Chat key={friend.id} friend={friend} me={directory.data.user_id} refresh={directory.reload}
      draft={drafts[friend.id]} setDraft={draft=>save(p=>({...p,[friend.id]:draft}))}/>:
      <div className="lc-net-pane lc-net-empty"><MessageCircle size={30}/><h3>选择好友查看消息</h3></div>}
  </div>;
}
