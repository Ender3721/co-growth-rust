import {useContext,useEffect,useRef,useState} from "react";
import {useManager} from "../manage/service";
import {UsersRound,Send,X,Globe,PanelsTopLeft,LockKeyhole} from "lucide-react";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {t,useUiLanguage} from "../../i18n";
import {Connection,useAction,useRead} from "./service";
import {Status} from "./Status";

type Friends={relations:{id:string;name:string;can_chat:boolean}[]};

export function ProjectShare({item,friends,close}:{item:ProjectSummary;friends:boolean;close:()=>void}){
  useUiLanguage();
  const account=useContext(Connection)!;
  const ref=useRef<HTMLDialogElement>(null);
  const share=Boolean(!item.privacyLocked&&friends&&!account.offline&&account.workspaceAccess);
  const people=useRead<Friends>(share?{action:"friends"}:null);
  const list=people.data?.relations.filter(person=>person.can_chat);
  const [to,choose]=useState("");
  const selected=list?.find(person=>person.id===to);
  const [client,replace]=useState(()=>crypto.randomUUID());
  const [sent,done]=useState(false);
  const action=useAction();
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const manager=useManager();
  function open(mode:string){
    if(action.busy)return;
    close();
    manager.open({page:mode==="privacy"?"privacy":mode==="read"?"read":"share",item,mode});
  }
  function send(){
    const cardId=item.accountCard;
    if(!share||!selected||!cardId||sent)return;
    void action.run(async submit=>{
      await submit({action:"send",id:selected.id,body:"",client,source:{id:cardId,kind:"card"}});
      done(true);
    });
  }
  return <dialog className="lc-project-share" aria-label={item.title} ref={ref}
    onCancel={e=>{e.preventDefault();close();}}>
    <header><h2>{item.title}</h2>
      <button className="lc-icon" type="button" aria-label={t("关闭")} onClick={close}><X size={16}/></button>
    </header>
    {item.privacyLocked?<p>{item.viewProtected?t("每次查看强锁卡片都要验证密钥。"):t("此卡已上锁，解锁前无法分享。")}</p>:share?
      sent?<p role="status">{t("已发送给 {0}",selected?.name??"")}</p>:<>
        <Status {...people}/>
        {list?.length?<form onSubmit={e=>{e.preventDefault();send();}}>
          <label>{t("发送给好友")}
            <select value={to} disabled={action.busy} onChange={e=>{choose(e.target.value);replace(crypto.randomUUID());action.clear();}}>
              <option value="">{t("选择好友")}</option>
              {list.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          <p>{t("将发送个人空间当前版本的副本。后续修改不会改变副本。")}</p>
          <Status {...action}/>
          <button type="submit" className="lc-primary" disabled={!selected||action.busy}>
            <Send size={15}/>{action.error?t("重试"):t("发送卡片")}
          </button>
        </form>:list&&<p>{t("目前没有可发送的好友。")}</p>}
      </>:null}
    {!account.offline&&<div className="lc-project-targets">
      {!item.privacyLocked&&<>
        <button disabled={action.busy} onClick={()=>open("team")}><UsersRound size={16}/>{t("复制到团队")}</button>
        <button disabled={action.busy} onClick={()=>open("canvas")}><PanelsTopLeft size={16}/>{t("加入个人画布")}</button>
        <button disabled={action.busy} onClick={()=>open("trace")}><Globe size={16}/>{t("分享到广场")}</button>
      </>}
      <button disabled={action.busy} onClick={()=>open(item.viewProtected?"read":"privacy")}><LockKeyhole size={16}/>{t(item.viewProtected?"验证查看密钥":"管理隐私锁")}</button>
    </div>}
  </dialog>;
}
