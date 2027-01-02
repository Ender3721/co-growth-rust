import {useEffect,useRef,useState} from "react";
import type {ProjectSummary} from "@co-growth/contracts/graph";
import {viewKeyStateSchema} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {SharedSnapshot,type Snapshot} from "../online/SharedSnapshot";
import {Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit,type Location,type Spaces} from "./service";
import type {CanvasRow} from "./Teams";
import {useStableCopy} from "./copies";
import {canManageStrongLock,togglePrivacy} from "./CardLock";

type Card=ProjectSummary&{accountCard:string};
type Content={title:string;content:string;summary?:string;notes?:string};
function Privacy({item,mode}:{item:Card;mode?:string}){
  const m=useManager(),submit=useSubmit();
  const stronger=canManageStrongLock(item);
  const key=useRemote<unknown>(stronger?"viewKey":null);
  const state=viewKeyStateSchema.safeParse(key.data).data;
  const [remove,ask]=useState(false),[content,show]=useState<Content>(),[done,finish]=useState(false);
  const attempt=useRef(0),field=useRef<HTMLInputElement>(null);
  const hide=()=>{attempt.current++;show(undefined);if(field.current)field.current.value="";};
  useEffect(()=>{
    const obscure=()=>{if(document.hidden)hide();};
    window.addEventListener("blur",hide);document.addEventListener("visibilitychange",obscure);
    return()=>{attempt.current++;window.removeEventListener("blur",hide);document.removeEventListener("visibilitychange",obscure);};
  },[]);
  const after=async()=>{
    finish(true);m.refresh();
    const refreshed=await m.account.sync("download");
    return refreshed?t("账号和本机卡片已更新"):t("账号已更新。请同步后核对本机卡片。");
  };
  const busy=submit.busy||m.account.syncing;
  if(done)return <><h3>{item.title}</h3><Status {...submit}/><button disabled={submit.busy} onClick={m.close}>{t("完成")}</button></>;
  if(content)return <>
    <section className="mg-card">
      <h3>{content.title}</h3>
      <p className="mg-note">{t("离开窗口即隐藏，再次查看需重新输入密钥。")}</p>
      {content.summary&&content.summary!==content.content&&<p className="mg-wrap">{content.summary}</p>}
      <div className="mg-scroll mg-wrap">{content.content}</div>
      {content.notes&&<><h4>{t("个人理解")}</h4><p className="mg-wrap">{content.notes}</p></>}
    </section>
    <button onClick={hide}>{t("立即隐藏")}</button>
  </>;
  return <>
    <h3>{item.title}</h3>
    {!item.viewProtected&&mode!=="strong"&&<section className="mg-card">
      <b>{t(item.privacyLocked?"轻锁已开启":"轻锁")}</b>
      <p>{t("轻锁隐藏列表正文，限制分享和自动引用。自己仍可打开阅读。")}</p>
      <button disabled={busy} onClick={()=>submit.run(async call=>{await togglePrivacy(call,item);return after();})}>
        {t(item.privacyLocked?"解除轻锁":"开启轻锁")}
      </button>
    </section>}
    {stronger&&<section className="mg-card">
      <h3>{t(remove?"解除强锁":item.viewProtected?"仅查看这一次":"开启强锁")}</h3>
      <p>{t(remove?"解除后恢复加锁前的状态，正文将重新同步到你的个人设备。":item.viewProtected
        ?"查看不会解除强锁。每次打开都需要查看密钥。"
        :"仅适用于未分享、未关联、无附件的个人文字知识卡。每次查看都需要密钥。")}</p>
      {!item.viewProtected&&<small>{t("强锁不会擦除设备已保存的历史文件。其他设备需联网同步后才会隐藏正文。")}</small>}
      <Status {...key}/>
      {state&&!state.configured&&<button onClick={()=>m.open("key")}>{t("先设置卡片查看密钥")}</button>}
      {state?.configured&&<form className="mg-stack" autoComplete="off" onSubmit={e=>{
        e.preventDefault();
        const input=field.current;
        if(!input?.value||busy)return;
        const token=input.value;input.value="";
        const seq=++attempt.current;
        const action=item.viewProtected?(remove?"remove":"view"):"protect";
        void submit.run(async call=>{
          if(action==="view"){
            const value=await call<Content>({action,id:item.accountCard,body:{key:token}});
            if(seq===attempt.current&&!document.hidden)show(value);
            return;
          }
          if(action==="protect"&&!item.accountVersion)throw Error(t("请同步后核对卡片状态。"));
          await call({action,id:item.accountCard,confirmed:true,body:action==="remove"?{key:token}:
            {key:token,version:item.accountVersion,previous:!!item.privacyLocked}});
          return after();
        });
      }}>
        <label>{t("卡片查看密钥")}<input ref={field} type="password" required autoComplete="new-password" maxLength={128}/></label>
        <div className="mg-row">
          <button className={remove?"mg-danger":"mg-primary"} disabled={busy}>
            {t(item.viewProtected?remove?"确认解除强锁":"验证并查看":"验证并开启强锁")}</button>
          {item.viewProtected&&<button type="button" disabled={busy} onClick={()=>{hide();submit.clear();ask(!remove);}}>
            {t(remove?"取消":"解除强锁")}</button>}
        </div>
      </form>}
    </section>}
    <Status {...submit}/>
  </>;
}

function Destination({item,team}:{item:Card;team:boolean}){
  const m=useManager(),submit=useSubmit(),copy=useStableCopy();
  const teams=useRemote<Spaces>(team?"workspaces":null);
  const canvases=useRemote<{canvases:CanvasRow[]}>(team?null:"canvases");
  const [id,choose]=useState(""),[search,filter]=useState("");
  const all=team?teams.data?.workspaces.filter(w=>w.type==="organization"&&!w.shared_personal&&w.role!=="viewer").map(w=>({id:w.id,title:w.name}))
    :canvases.data?.canvases.filter(c=>c.permission!=="viewer");
  const rows=all?.filter(v=>v.title.toLowerCase().includes(search.trim().toLowerCase()));
  const selected=rows?.find(v=>v.id===id);
  return <section className="mg-card">
    <p>{t(team?"复制一份到团队知识库，团队成员可阅读。以后的修改互不影响。":"选择一个个人画布，把当前账号卡片加入画布。")}</p>
    <Status {...(team?teams:canvases)}/>
    {all&&!all.length&&<p>{t(team?"没有可编辑的团队。":"没有可编辑的个人画布。")}</p>}
    {!!all?.length&&<>
      {all.length>8&&<input type="search" disabled={submit.busy} value={search} onChange={e=>{filter(e.target.value);choose("");}} placeholder={t("按名称查找")} aria-label={t("按名称查找")}/>}
      <label>{t(team?"团队":"个人画布")}
        <select value={id} disabled={submit.busy} onChange={e=>{choose(e.target.value);submit.clear();}}>
          <option value="">{t("请选择")}</option>
          {rows?.map(v=><option key={v.id} value={v.id}>{v.title||t("未命名画布")}</option>)}
        </select>
      </label>
      <div><button className="mg-primary" disabled={!selected||submit.busy||!!submit.message} onClick={()=>submit.run(async call=>{
        if(!selected)return;
        if(team)await copy(call,"teamCopy",id,item.accountCard);
        else await call({action:"addCard",id,body:{card_id:item.accountCard}});
        m.refresh();
        if(!team&&!await m.account.sync("download"))return t("已加入云端画布，请同步后查看。");
        return t(team?"已复制到「{0}」":"已加入「{0}」",selected.title);
      })}>{t(team?"确认复制到团队":"加入个人画布")}</button></div>
    </>}
    <Status {...submit}/>
  </section>;
}
type Preview={snapshot:Snapshot["snapshot"]&{title:string};hash:string;post_version?:number;introduction:string};
function Publish({item}:{item:Card}){
  const [preview,show]=useState<Preview>(),[intro,describe]=useState(""),[agree,check]=useState(false);
  const submit=useSubmit(),source={kind:"card",id:item.accountCard};
  useDraft(!!preview&&!submit.message&&intro!==preview.introduction);
  return <section className="mg-card">
    <p>{t("广场上的内容审核通过后可公开阅读和导入。请先检查将要公开的内容。")}</p>
    {!submit.message&&<button disabled={submit.busy} onClick={()=>submit.run(async call=>{
      check(false);
      const data=await call<Preview>({action:"previewTrace",body:source});
      if(!preview)describe(data.introduction);
      show(data);
    })}>{t(preview?"刷新预览":"预览公开内容")}</button>}
    {preview&&!submit.message&&<>
      <div className="mg-scroll">
        <h3>{preview.snapshot.title}</h3>
        <SharedSnapshot snapshot={preview.snapshot} title={preview.snapshot.title}/>
      </div>
      <label>{t("介绍")}<textarea maxLength={600} value={intro} onChange={e=>{describe(e.target.value);check(false);}}/></label>
      <label className="mg-check"><input type="checkbox" checked={agree} onChange={e=>check(e.target.checked)}/>
        {t(preview.post_version?"我已检查公开内容，同意更新原来的分享并重新送审。":"我有权分享这些内容，确认可以公开。")}</label>
      <button className="mg-primary" disabled={!agree||submit.busy} onClick={()=>submit.run(async call=>{
        await call({action:"shareTrace",confirmed:true,body:{source,confirmed:true,hash:preview.hash,introduction:intro,expected_version:preview.post_version}});
        return t("已提交审核，可以在广场查看进度。");
      })}>{t("确认送审")}</button>
    </>}
    <Status {...submit}/>
  </section>;
}
export default function Cards({route}:{route:Location}){
  const m=useManager(),item=route.item as Card|undefined;
  if(!item?.accountCard)return <p>{t("请同步后核对卡片状态。")}</p>;
  if(!m.account.workspaceAccess)return <button onClick={()=>m.open("access")}>{t("请先允许当前设备操作个人空间。")}</button>;
  if(route.page!=="share"||item.privacyLocked)return <Privacy key={item.accountCard+":"+route.page+":"+route.mode} item={item} mode={route.mode}/>;
  return <>
    <h3>{item.title}</h3>
    {route.mode==="trace"?<Publish item={item}/>:<Destination team={route.mode==="team"} item={item}/>}
  </>;
}
