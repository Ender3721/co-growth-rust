import {Cloud,CloudOff,LogOut,RefreshCw,UserRound} from "lucide-react";
import {Consent} from "./online/Consent";
import {SyncProgress} from "./SyncProgress";
import type {AccountControls} from "./useAccount";
import {OfflineLabel,type Availability} from "../workbench-ui";
type Props={sync:Availability;available:(id:string)=>boolean;configure:(id:string)=>void;account:AccountControls;busy:boolean;perform:(op:()=>Promise<void>)=>Promise<void>;
  reload:(id?:string)=>Promise<void>};
export function AccountSettings({account:a,busy,perform,reload,available,configure,sync}:Props){
  const d=a.device,disabled=busy||a.busy||a.syncing;
  const missing=!available("device.login")?"device.login":d?.personal&&!available("device.sync")?"device.sync":"";
  const paused=missing&&<button disabled={disabled} onClick={()=>configure(missing)}>在构建空间恢复{missing==="device.login"?"登录":"同步"}</button>;
  if(!d)return <section className="lc-account">
    <h3><UserRound size={18}/> 免登录使用中</h3>
    <p>当前内容只保存在本机。登录后，个人空间与本机库分开存放。</p>
    {paused||<button disabled={disabled} onClick={()=>void perform(a.login)}><Cloud size={15}/> 登录并同步</button>}
    {a.notice&&<p role="alert">{a.notice}</p>}
  </section>;
  return <section className="lc-account">
    <h3><UserRound size={18}/> {d.name}{a.offline?<OfflineLabel/>:<small className="lc-online-tag">在线</small>}</h3>
    <p>{missing?"账号连接或同步已暂停。之前的内容保存在本机。":d.personal?"个人空间自动同步。其他空间只保存在本机。":"已登录。本机库不同步，可以使用已授权的在线功能。"}</p>
    <p className="lc-muted">{d.resumable?"离线授权至 "+new Date(d.until).toLocaleString():"本次运行有效，关闭程序后需重新登录。"} · 设备 {d.id.slice(-6).toUpperCase()}</p>
    {!missing&&d.personal&&a.syncing&&<SyncProgress progress={a.progress}/>}
    {!missing&&a.summary&&(!d.personal||!a.syncing)&&<p className="lc-sync-result" role="status">{a.notice?<CloudOff size={16}/>:<Cloud size={16}/>}{a.summary}</p>}
    <div className="lc-account-actions">
      {paused||d.personal&&sync!=="hidden"&&<button disabled={disabled||sync==="offline"} onClick={()=>void perform(async()=>{
        if(await a.sync()){await reload();a.loaded();}
      })}><RefreshCw size={14}/> 立即同步{sync==="offline"&&<OfflineLabel/>}</button>}
      {a.offline&&!missing&&<button disabled={disabled} onClick={()=>void a.sync()}><RefreshCw size={14}/> 重新连接</button>}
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
