import {t} from "../../i18n";
import {useContext,useEffect,useRef,useState} from "react";
import {Archive,Check,Copy,MessageCircle,MoreHorizontal,RefreshCw,Send,UserRoundPlus,X} from "lucide-react";
import {GemArtwork} from "../../PersonalGem";
import type {GemSnapshot} from "../../personalGemTypes";
import {ManageButton} from "../manage/controls";
import {personalGemPortrait} from "../../personalGemPortrait";
import {fileCard,FriendShare,ReceivedItem} from "./FriendShare";
import {Connection,date,useAction,useRead,type FriendSource} from "./service";
import {Status} from "./Status";
import "./friends.css";

type Relation={gem?:GemSnapshot;id:string;name:string;status:string;version:number;incoming:boolean;can_chat:boolean;has_history:boolean;blocked_by_me?:boolean;unread:number};
type Directory={gem?:GemSnapshot;code:string;user_id:string;relations:Relation[]};
type ChatMessage={id:string;sender_id:string;client_id:string;body:string;created_at:string;items?:{title:string;kind:string;size?:number|null}[]};
type Thread={messages:ChatMessage[];can_chat:boolean;more:boolean};
type Draft={body:string;client:string;source?:FriendSource;file?:File};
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
  const attachment=draft?.source||draft?.file;
  const ready=(draft?.body.trim()||attachment)&&(!attachment||workspace);
  function edit(change:Partial<Draft>){
    out.clear();setDraft({body:"",...draft,...change,client:crypto.randomUUID()});
  }
  function submit(){
    if(!draft||!ready||!friend.can_chat||!canSend)return;
    void out.run(async (send,signal)=>{
      const {body,client,source,file}=draft;
      const filePayload=file?await fileCard(file,signal):undefined;
      signal.throwIfAborted();
      const {message}=await send<{message:ChatMessage}>({action:"send",id,body,client,
        source:source&&{id:source.id,kind:source.kind},fileCard:filePayload});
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
    <Status {...out} error={out.error&&attachment?t("未发送「{0}」。{1}",draft?.source?.title||draft?.file?.name||"",out.error):out.error}/>
    {friend.can_chat&&canSend?<form className="lc-net-compose" onSubmit={e=>{e.preventDefault();submit();}}>
      <FriendShare source={draft?.source} file={draft?.file} change={(source,file)=>edit({source,file})} busy={out.busy}/>
      {!workspace&&attachment&&<button type="button" className="lc-text" onClick={()=>edit({source:undefined,file:undefined})}>{t("授权已撤回，移除待发内容")}</button>}
      <textarea aria-label={t("消息")} disabled={out.busy} value={draft?.body??""} rows={3} maxLength={4000}
        placeholder={t("输入消息，Ctrl + Enter 发送")} onKeyDown={e=>{
          if((e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();submit();}
        }} onChange={e=>edit({body:e.target.value})}/>
      <button className="primary-button inline" disabled={!ready||out.busy}><Send size={16}/>{out.busy?t("正在发送…"):t("发送")}</button>
    </form>:result.data&&<p className="lc-net-note">{t("当前只能查看历史记录。")}</p>}
  </article>;
}

function GemDetail({peer,dismiss,chat}:{peer:Relation;dismiss:()=>void;chat:()=>void}){
  const modal=useRef<HTMLDialogElement>(null);
  useEffect(()=>{modal.current?.showModal();},[]);
  return <dialog className="lc-friend-detail lc-peer-gem" ref={modal} onClose={dismiss}
      aria-label={t("查看 {0} 的宝石",peer.name)}>
    <div className="lc-net-bar"><h3>{peer.name}</h3>
      <button type="button" aria-label={t("关闭")} onClick={()=>modal.current?.close()} className="lc-icon"><X size={18}/></button></div>
    <GemArtwork gem={peer.gem} size={132}/>
    <p>{peer.gem?.appearance?personalGemPortrait(peer.gem.appearance):t("这位好友暂未展示宝石。")}</p>
    <button type="button" className="primary-button inline" onClick={chat}><MessageCircle size={16}/>{t("打开聊天")}</button>
  </dialog>;
}

export function Friends(){
  const account=useContext(Connection)!;
  const directory=useRead<Directory>({action:"friends",includeGem:account.workspaceAccess},10000);
  const [filter,search]=useState("");
  const [tab,setTab]=useState<"friends"|"requests"|"archive">("friends");
  const [detail,view]=useState(""),[options,toggle]=useState("");
  const [all,expand]=useState(false);
  const action=useAction();
  const [code,edit]=useState(""),[notice,tell]=useState("");
  const [chosen,open]=useState("");
  const [drafts,save]=useState<Record<string,Draft|undefined>>({});
  const relations=directory.data?.relations??[];
  const pending=relations.filter(f=>f.status==="pending");
  const friends=relations.filter(f=>f.can_chat);
  const archive=relations.filter(f=>f.status!=="pending"&&!f.can_chat);
  const contacts=tab==="archive"?archive:friends.filter(f=>f.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const friend=relations.find(f=>f.id===chosen&&(f.has_history||f.can_chat));
  const peer=friends.find(f=>f.id===detail);

  function switchTab(next:typeof tab){
    toggle("");setTab(next);
  }
  function respond(f:Relation,decision:"accept"|"decline"|"cancel"|"remove"|"block"|"unblock"){
    if((decision==="remove"||decision==="block")&&!window.confirm(
        t(decision==="remove"?"移除好友后停止聊天，已有记录保留。":"屏蔽后停止好友申请和聊天，已有记录保留。")))return;
    tell("");toggle("");
    void action.run(async send=>{
      try{
        await send({action:"respond",id:f.id,version:f.version,decision});
        if(decision==="accept"){open(f.id);search("");switchTab("friends");}
        if(decision==="block"||decision==="remove")switchTab("archive");
        const messages={accept:"已接受好友申请",decline:"已拒绝好友申请",cancel:"已取消申请",
          remove:"已移除好友",block:"已屏蔽",unblock:"已解除屏蔽"};
        tell(t(messages[decision]));
      }finally{directory.reload();}
    });
  }
  function block(f:Relation){
    return <button type="button" className="lc-text" disabled={action.busy}
      onClick={()=>respond(f,f.blocked_by_me?"unblock":"block")}>{t(f.blocked_by_me?"解除屏蔽":"屏蔽")}</button>;
  }
  return <div className="lc-friends">
    {directory.data&&<header className="lc-net-pane lc-friend-header">
      {account.workspaceAccess&&<div><small>{t("我的宝石")}</small>
        <ManageButton to="gem" label={t("我的宝石与图鉴")} className="lc-my-gem"><GemArtwork gem={directory.data.gem} size={60}/></ManageButton></div>}
      <div className="lc-peer-shelf"><small>{t("好友的宝石")}</small><div className="lc-gem-shelf">
        {(all?friends:friends.slice(0,6)).map(f=><button type="button" key={f.id} title={f.name} className="lc-peer-jewel"
          aria-label={t("查看 {0} 的宝石",f.name)} onClick={()=>view(f.id)}><GemArtwork gem={f.gem} size={44}/></button>)}
        {!friends.length&&<GemArtwork size={42}/>}
        {friends.length>6&&<button className="lc-more-gems" type="button" aria-expanded={all} aria-label={t(all?"收起好友宝石":"展开好友宝石")}
          onClick={()=>expand(!all)}>{all?"−":"+"+(friends.length-6)}</button>}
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
        <form className="lc-net-bar lc-friend-add" onSubmit={e=>{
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
        {tab==="requests"&&pending.map(f=><div className="lc-pending-row" key={f.id}><strong>{f.name}</strong>
          {f.incoming?<><button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"accept")}><Check size={14}/>{t("接受")}</button>
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"decline")}>{t("拒绝")}</button></>:
            <button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"cancel")}>{t("取消申请")}</button>}{block(f)}</div>)}
        {tab!=="requests"&&<>
          {tab==="friends"?<input type="search" value={filter} aria-label={t("搜索好友")} placeholder={t("搜索好友")}
            onChange={e=>{search(e.target.value);toggle("");}}/>:<strong>{t("已移除与屏蔽")}</strong>}
          <div className="lc-net-list lc-contact-list">
            {contacts.map(f=><div className="lc-peer-row" key={f.id}>
              <button type="button" aria-pressed={f.id===chosen} onClick={()=>{toggle("");open(f.id);}} disabled={!f.can_chat&&!f.has_history}
                aria-label={t(f.can_chat?"与 {0} 聊天":"查看与 {0} 的历史记录",f.name)}>
                <GemArtwork gem={f.gem} size={32}/><strong>{f.name}</strong>{!!f.unread&&f.can_chat&&<b>{t("{0} 条未读",f.unread)}</b>}
                {(drafts[f.id]?.body||drafts[f.id]?.source||drafts[f.id]?.file)&&<small>{t("有草稿")}</small>}
                {!f.can_chat&&<small>{t(f.blocked_by_me?"已屏蔽":"关系已结束")}</small>}
              </button>
              <button className="lc-peer-more" type="button" aria-expanded={options===f.id} aria-label={t("管理与 {0} 的关系",f.name)}
                onClick={()=>toggle(options===f.id?"":f.id)}><MoreHorizontal size={16}/></button>
              {options===f.id&&<div>
                {f.can_chat&&<button className="lc-text" disabled={action.busy} onClick={()=>respond(f,"remove")}>{t("移除好友")}</button>}
                {block(f)}
              </div>}
            </div>)}
            {!contacts.length&&<p className="lc-net-note">{t(tab==="archive"?"暂无已移除或屏蔽的好友。":
              filter.trim()?"没有找到匹配的好友。":"还没有联系人。交换好友码后即可添加好友。")}</p>}
          </div>
          <button type="button" className="lc-text" aria-expanded={tab==="archive"} onClick={()=>switchTab(tab==="archive"?"friends":"archive")}>
            <Archive size={14}/>{t(tab==="archive"?"返回我的好友":"已移除与屏蔽")}</button>
        </>}
      </>}
    </section>
    {friend&&directory.data?<Chat key={friend.id} friend={friend} me={directory.data.user_id} refresh={directory.reload}
      draft={drafts[friend.id]} setDraft={draft=>save(p=>({...p,[friend.id]:draft}))}/>:
      <div className="lc-net-pane lc-net-empty"><MessageCircle size={30}/><h3>{t("选择好友查看消息")}</h3></div>}
    </div>
    {peer&&<GemDetail peer={peer} dismiss={()=>view("")}
      chat={()=>{search("");switchTab("friends");open(peer.id);view("");}}/>}
  </div>;
}
