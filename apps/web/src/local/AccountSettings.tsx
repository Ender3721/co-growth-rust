import {ManageButton} from "./manage/controls";
import {useManager} from "./manage/service";
import {ProfileInfo,type Profile} from "./SettingsOnline";
import {fileSyncChoice} from "./cgraph/space";
import {useEffect,useRef,useState} from "react";
import {Cloud,CheckCircle2,CloudDownload,CloudOff,CloudUpload,LockKeyhole,LogOut,RefreshCw,UserRound} from "lucide-react";
import {t} from "../i18n";
import {Consent} from "./online/Consent";
import {NetworkMode} from "./NetworkMode";
import {SyncProgress} from "./SyncProgress";
import type {AccountControls} from "./useAccount";
import {OfflineLabel,type Availability} from "../workbench-ui";
type Manual="upload"|"download";

function TransferConfirmation({mode,disabled,cancel,confirm}:{mode:Manual;disabled:boolean;cancel:()=>void;confirm:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const upload=mode==="upload";
  return <dialog ref={dialog} className="lc-transfer-confirm" aria-labelledby="transfer-title"
    aria-describedby="transfer-risk" onCancel={cancel}>
    <h3 id="transfer-title">{upload?<CloudUpload size={20}/>:<CloudDownload size={20}/>}
      {upload?t("仅上传到云端？"):t("仅下载到本机？")}</h3>
    <p id="transfer-risk">{upload?
      t("会把个人空间的本机改动发送到云端，更新其他设备能看到的内容。云端已有新改动的项目会跳过，不会下载到本机。"):
      t("会用云端版本更新个人空间中未修改的本机内容。本机尚未上传的修改会保留，其他设备暂时看不到这些修改。")}</p>
    <p>{t("只影响这一次操作，之后仍会自动双向同步。")}</p>
    <div><button type="button" onClick={cancel}>{t("取消")}</button>
      <button className="lc-primary" type="button" disabled={disabled} onClick={confirm}>{upload?t("确认上传"):t("确认下载")}</button>
    </div>
  </dialog>;
}
type Props={leave:()=>boolean;sync:Availability;available:(id:string)=>boolean;configure:(id:string)=>void;account:AccountControls;busy:boolean;perform:(op:()=>Promise<void>)=>Promise<void>;
  reload:(id?:string)=>Promise<void>};
function FileSyncPreference({owner}:{owner:string}) {
  const [enabled, set]=useState<boolean>();
  const [error, report]=useState("");
  const [saving, wait]=useState(false);
  useEffect(()=>{
    let active=true;
    void fileSyncChoice(owner).then(v=>{if(active)set(v);}).catch(()=>{if(active)report(t("无法读取图文档同步设置"));});
    return ()=>{active=false;};
  },[owner]);
  async function change(value:boolean){
    if(saving||enabled===undefined)return;
    wait(true);report("");
    try {set(await fileSyncChoice(owner,value));}
    catch {report(t("设置未保存，请重试。"));}
    finally {wait(false);}
  }
  return <div className="lc-file-preference">
    <label><input type="checkbox" disabled={saving||enabled===undefined} checked={enabled??false}
      onChange={e=>void change(e.target.checked)}/> {t("新建图文档默认同步到个人空间")}</label>
    <p>{t("开启后，新建文件的内容和附件会在联网时上传。已有文件、打开的外部文件和另存副本不受影响。")}</p>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export function AccountSettings({profile,account:a,leave,busy,perform,reload,available,configure,sync}:Props&{profile?:Profile}){
  const management=useManager();
  const d=a.device,disabled=busy||a.busy||a.syncing||a.changingMode;
  const [choice,choose]=useState<Manual>();
  useEffect(()=>choose(undefined),[d?.id]);
  const blocked=disabled||a.offline;
  const report=d?.personal&&!a.syncing&&!a.manualOffline&&!a.notice?a.report:undefined;
  const issues=report?.issues,v=report?.verification;
  const difference=v&&(v.matched!==v.total||v.favoriteDifferences>0||!!v.pinDifferences);
  const warning=!!(a.notice||difference||report?.skipped||report?.pending||report?.protectedGraphs||report?.conflicts.length);
  const names:Record<string,string>={card:"卡片",graph:"联图",canvas:"画布",stored:"库内对象",favorite:"收藏"};
  const missing=!available("device.login")?"device.login":d?.personal&&!available("device.sync")?"device.sync":"";
  const paused=missing&&<button disabled={disabled} onClick={()=>configure(missing)}>{t("在构建空间恢复")}{missing==="device.login"?t("登录"):t("同步")}</button>;
  if(!d)return <section className="lc-account">
    <h3><UserRound size={18}/> {t("免登录使用中")}</h3>
    <p>{t("当前内容只保存在本机。登录后，个人空间与本机库分开存放。")}</p>
    {paused||<button disabled={disabled} onClick={()=>{if(leave())void perform(a.login);}}><Cloud size={15}/> {t("登录并同步")}</button>}
    {a.notice&&<p role="alert">{a.notice}</p>}
  </section>;
  return <section className="lc-account">
    <h3><UserRound size={18}/> {profile?.name||d.name}<NetworkMode account={a}/></h3>
    {profile&&<ProfileInfo profile={profile} disabled={blocked}/>}
    <div className="lc-buttons lc-owner-buttons">
      <ManageButton to="identity" disabled={blocked}>{t("账号信息")}</ManageButton>
      {!profile&&<ManageButton to="password" disabled={blocked}>{t("通过邮箱修改密码")}</ManageButton>}
      <ManageButton to="devices" disabled={blocked}>{t("已授权设备")}</ManageButton>
      <ManageButton to="key" disabled={blocked}>{t("卡片查看密钥")}</ManageButton>
      {management.unlocked&&<button type="button" className="lc-text" onClick={management.lock}><LockKeyhole size={14}/>{t("锁定账号管理")}</button>}
    </div>
    <p>{missing?t("账号连接或同步已暂停。之前的内容保存在本机。"):d.personal?t("个人空间自动双向同步。其他空间只保存在本机。"):t("已登录。本机库不同步，可以使用已授权的在线功能。")}</p>
    <p className="lc-muted">{d.resumable?t("离线授权至 ")+new Date(d.until).toLocaleString():t("本次运行有效，关闭程序后需重新登录。")} {t("· 设备")} {d.id.slice(-6).toUpperCase()}</p>
    {!missing&&d.personal&&a.syncing&&!a.manualOffline&&<SyncProgress progress={a.progress}/>}
    {!missing&&a.summary&&(!d.personal||!a.syncing)&&<p className="lc-sync-result" role="status" data-warning={warning}>
      {a.notice||a.manualOffline?<CloudOff size={16}/>:v&&!warning?<CheckCircle2 size={16}/>:<Cloud size={16}/>}{a.summary}</p>}
    {!missing&&!a.syncing&&!a.manualOffline&&!!issues?.length&&<details className="lc-issues">
      <summary>{t("查看未同步原因")}</summary>
      <ul>{issues.map((item,i)=><li key={i}>{item.direction==="upload"?t("上传"):t("下载")} · {t(names[item.kind]||"内容")} {item.title?"「"+item.title+"」":t("尾号 ")+item.key} · {item.reason}</li>)}</ul>
      {a.report!.skipped>issues.length&&<p>{t("仅显示前")} {issues.length} {t("项。")}</p>}
    </details>}
    {!missing&&v&&<details className="lc-issues lc-verification">
      <summary>{t("同步详情")}</summary>
      <p>{t("本次核对了 {0} 张卡片、{1} 幅联图和 {2} 幅画布。",v.cards,v.graphs,v.canvases)}
        {v.stored>0&&t("另有 {0} 个独立库对象。",v.stored)}</p>
      {v.pinnedCards!=null&&<p>{t("云端已置顶 {0} 张知识卡片，两端置顶差异 {1} 项。",v.pinnedCards,v.pinDifferences??0)}</p>}
      {v.pinnedCards===0&&<details><summary>{t("旧浏览器里的置顶没有同步？")}</summary><p>{t("早期版本把置顶保存在浏览器里。只需在原浏览器打开一次个人空间，再在这里点「立即同步」。")}</p></details>}
      {!!v.lockedCards&&<p className="lc-protected"><LockKeyhole size={15}/>
        {t("其中 {0} 张卡片保留隐私锁。同步不会把内容发给第三方模型。",v.lockedCards)}</p>}
      {difference&&!report?.skipped&&!report?.pending&&<p>{t("同步期间内容有变化，请再点一次「立即同步」核对。")}</p>}
    </details>}
    {!missing&&!!report?.protectedGraphs&&<p>{t("{0} 幅联图引用了已删除或无权访问的卡片。请在回收空间恢复卡片或向团队确认权限，再点「立即同步」。",report.protectedGraphs)}</p>}
    {paused||d.personal&&sync!=="hidden"&&<div className="lc-sync-options">
      <div className="lc-sync-auto">
        <button className="lc-primary" disabled={blocked} onClick={()=>void a.sync()}><RefreshCw size={15}/>{t("立即同步")}{sync==="offline"&&<OfflineLabel/>}</button>
        <p>{t("先比较两端的版本，只同步有变化的内容。两端都改过时，会保留本机冲突副本。")}</p>
      </div>
      {available("file.cgraph")&&<FileSyncPreference owner={d.account} key={d.account}/>}
      <div className="lc-transfer-choice" role="group" aria-label={t("手动单向同步")}>
        <span>{t("手动单向同步")}</span>
        <button disabled={blocked} onClick={()=>choose("upload")}><CloudUpload size={15}/>{t("上传到云端")}</button>
        <button disabled={blocked} onClick={()=>choose("download")}><CloudDownload size={15}/>{t("下载到本机")}</button>
      </div>
      {choice&&<TransferConfirmation mode={choice} disabled={blocked} cancel={()=>choose(undefined)}
        confirm={()=>{choose(undefined);void a.sync(choice);}}/>}
    </div>}
    <div className="lc-account-actions">
      {a.syncing&&!a.manualOffline?<button disabled={a.busy||a.changingMode} onClick={()=>void a.setManualOffline(true)}>
        <CloudOff size={14}/>{t("切回离线")}</button>:a.offline&&(!missing||a.manualOffline)&&
        <button disabled={disabled} onClick={()=>void a.setManualOffline(false)}><RefreshCw size={14}/>{a.manualOffline?t("切回在线"):t("重新连接")}</button>}
      <button disabled={disabled} onClick={()=>{
        if(leave()&&confirm(t("退出后将回到启动页。本机保留账号内容，待同步的改动会在下次登录同一账号后继续同步。")))void perform(a.logout);
      }}><LogOut size={14}/> {t("退出登录")}</button>
      <ManageButton className="lc-delete-account" to="deletion" disabled={blocked}>{t("注销账号")}</ManageButton>
    </div>
    {available("online.gateway")&&<Consent account={a} compact/>}
    {!!a.report?.copies.length&&<>
      <h4>{t("版本冲突 · 本机副本")}</h4>
      <p>{t("两边都有改动。云端版本已载入，以下副本仅在本机保存。")}</p>
      {a.report.copies.map(c=><button className="lc-copy" key={c.id} disabled={disabled} onClick={()=>void perform(()=>reload(c.id))}>{c.title}</button>)}
    </>}
  </section>;
}
