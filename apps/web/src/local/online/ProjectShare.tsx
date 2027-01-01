import {useContext,useEffect,useRef,useState} from "react";
import {ExternalLink,Send,X} from "lucide-react";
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
  const url="https://co-growth.cn/#card/"+item.accountCard;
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
    {item.privacyLocked?<p>{item.viewProtected?t("强锁卡片须在网页版验证密钥后查看。"):t("此卡已上锁，解锁前无法分享。")}</p>:share?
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
    {!account.offline&&<a className="lc-text" href={url} target="_blank" rel="noreferrer noopener">
      {item.viewProtected?t("去网页版验证"):item.privacyLocked?t("在网页管理隐私锁"):t("在网页分享或设置隐私锁")}<ExternalLink size={14}/>
    </a>}
  </dialog>;
}
