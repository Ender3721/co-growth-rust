import {Cloud,CloudDownload,CloudOff,CloudUpload,LogOut,RefreshCw,UserRound} from "lucide-react";
import {Consent} from "./online/Consent";
import {NetworkMode} from "./NetworkMode";
import {SyncProgress} from "./SyncProgress";
import type {AccountControls} from "./useAccount";
import {OfflineLabel,type Availability} from "../workbench-ui";
type Props={sync:Availability;available:(id:string)=>boolean;configure:(id:string)=>void;account:AccountControls;busy:boolean;perform:(op:()=>Promise<void>)=>Promise<void>;
  reload:(id?:string)=>Promise<void>};
export function AccountSettings({account:a,busy,perform,reload,available,configure,sync}:Props){
  const d=a.device,disabled=busy||a.busy||a.syncing||a.changingMode;
  const blocked=disabled||a.offline;
  const issues=a.report?.issues;
  const names:Record<string,string>={card:"卡片",graph:"联图",canvas:"画布",stored:"库内对象",favorite:"收藏"};
  const missing=!available("device.login")?"device.login":d?.personal&&!available("device.sync")?"device.sync":"";
  const paused=missing&&<button disabled={disabled} onClick={()=>configure(missing)}>在构建空间恢复{missing==="device.login"?"登录":"同步"}</button>;
  if(!d)return <section className="lc-account">
    <h3><UserRound size={18}/> 免登录使用中</h3>
    <p>当前内容只保存在本机。登录后，个人空间与本机库分开存放。</p>
    {paused||<button disabled={disabled} onClick={()=>void perform(a.login)}><Cloud size={15}/> 登录并同步</button>}
    {a.notice&&<p role="alert">{a.notice}</p>}
  </section>;
  return <section className="lc-account">
    <h3><UserRound size={18}/> {d.name}<NetworkMode account={a}/></h3>
    <p>{missing?"账号连接或同步已暂停。之前的内容保存在本机。":d.personal?"个人空间自动双向同步。其他空间只保存在本机。":"已登录。本机库不同步，可以使用已授权的在线功能。"}</p>
    <p className="lc-muted">{d.resumable?"离线授权至 "+new Date(d.until).toLocaleString():"本次运行有效，关闭程序后需重新登录。"} · 设备 {d.id.slice(-6).toUpperCase()}</p>
    {!missing&&d.personal&&a.syncing&&!a.manualOffline&&<SyncProgress progress={a.progress}/>}
    {!missing&&a.summary&&(!d.personal||!a.syncing)&&<p className="lc-sync-result" role="status">{a.notice?<CloudOff size={16}/>:<Cloud size={16}/>}{a.summary}</p>}
    {!missing&&!a.syncing&&!a.manualOffline&&!!issues?.length&&<details className="lc-issues">
      <summary>查看未同步原因</summary>
      <ul>{issues.map((item,i)=><li key={i}>{item.direction==="upload"?"上传":"下载"} · {names[item.kind]||"内容"} {item.title?"「"+item.title+"」":"尾号 "+item.key} · {item.reason}</li>)}</ul>
      {a.report!.skipped>issues.length&&<p>仅显示前 {issues.length} 项。</p>}
    </details>}
    {paused||d.personal&&sync!=="hidden"&&<div className="lc-transfer-choice" role="group" aria-label="个人空间同步">
      <button disabled={blocked} title="上传本机改动，并下载云端更新" onClick={()=>void a.sync()}><RefreshCw size={14}/> 立即同步{sync==="offline"&&<OfflineLabel/>}</button>
      <button disabled={blocked} title="本次只发送本机改动" onClick={()=>void a.sync("upload")}><CloudUpload size={15}/>上传到云端</button>
      <button disabled={blocked} title="本次只下载云端更新，保留本机未上传的改动" onClick={()=>void a.sync("download")}><CloudDownload size={15}/>下载到本机</button>
    </div>}
    <div className="lc-account-actions">
      {a.offline&&(!missing||a.manualOffline)&&<button disabled={disabled} onClick={()=>void a.setManualOffline(false)}><RefreshCw size={14}/>{a.manualOffline?"切回在线":"重新连接"}</button>}
      <button disabled={disabled} onClick={()=>{
        if(confirm("退出后将回到启动页。本机保留账号内容，待同步的改动会在下次登录同一账号后继续同步。"))void perform(a.logout);
      }}><LogOut size={14}/> 退出登录</button>
    </div>
    {available("online.gateway")&&<Consent account={a} compact/>}
    {!!a.report?.copies.length&&<>
      <h4>版本冲突 · 本机副本</h4>
      <p>两边都有改动。云端版本已载入，以下副本仅在本机保存。</p>
      {a.report.copies.map(c=><button className="lc-copy" key={c.id} disabled={disabled} onClick={()=>void perform(()=>reload(c.id))}>{c.title}</button>)}
    </>}
  </section>;
}
