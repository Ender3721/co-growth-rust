import {ManageButton} from "./manage/controls";
import {useManager} from "./manage/service";
import {t} from "../i18n";
import type {AccountControls} from "./useAccount";
import {Connection,useRead} from "./online/service";
import {Status} from "./online/Status";
import {useState} from "react";
import {ArrowRight,UsersRound,Cloud,FolderOpen,HardDrive,Pencil,Plus,UserRound} from "lucide-react";
import type {Catalog, LocalCommand} from "./repository";
import {LOCAL_FILES} from "./cgraph/space";
import "./spaces.css";

type Props={
  account:AccountControls;counts:Catalog["counts"];spaces:Catalog["spaces"];current:string;owner?:string;
  canCreate:boolean;files:boolean;busy:boolean;sync:boolean;offline:boolean;
  enter:(id:string)=>void;run:(cmd:LocalCommand)=>void;
};
type Team={id:string;name:string;role:"owner"|"admin"|"editor"|"viewer";members:number};
function TeamList({online}:{online:boolean}){
  const {data,...state}=useRead<{teams:Team[]}>(online?{action:"teams"}:null);
  const m=useManager();
  const labels={owner:"负责人",admin:"管理员",editor:"编辑",viewer:"只读"};
  if(!m.account.device)return null;
  return <>
    <div className="lc-space-toolbar">
      <h3>{t("团队空间")}</h3>
      <ManageButton to="teams" className="lc-text"><Plus size={16}/>{t("创建或管理团队")}</ManageButton>
    </div>
    <Status {...state} data={data}/>
    {data&&!data.teams.length&&<p className="lc-muted">{t("暂未加入团队")}</p>}
    <div className="lc-space-list">{data?.teams.map(team=><article key={team.id}>
      <div className="lc-space-info">
        <span className="lc-space-avatar"><UsersRound size={21}/></span>
        <div><h3>{team.name}</h3><p>{t(labels[team.role])} · {t("{0} 位成员",team.members)}</p></div>
        <ManageButton to={{page:"team",id:team.id}} className="lc-text">
          {t(team.role==="owner"||team.role==="admin"?"管理团队":"查看团队")} <ArrowRight size={15}/>
        </ManageButton>
      </div>
    </article>)}</div>
  </>;
}
export function SpaceManager({account,counts,spaces,current,owner,canCreate,files,busy,sync,offline,enter,run}:Props){
  const {revision}=useManager();
  const [editing,edit]=useState<string>();
  const [name,type]=useState("");
  const selected=spaces.find(s=>s.id===editing);
  const rows=files?[...spaces,{id:LOCAL_FILES,title:"本地空间",canvases:null}]:spaces;
  const title=name.trim();
  const duplicate=rows.some(s=>s.id!==editing&&s.title===title);
  const submit=!!title&&!duplicate&&(!selected||selected.title!==title);
  function form(){
    return <form className="lc-space-edit" onSubmit={e=>{
      e.preventDefault();
      if(submit&&!busy)run(selected?{action:"renameSpace",id:selected.id,previous:selected.title,title}:{action:"newSpace",title});
    }}>
      <label>{t("空间名称")}<input autoFocus value={name} placeholder={t("输入空间名称")} maxLength={120} onChange={e=>type(e.currentTarget.value)} disabled={busy}/></label>
      <div>
        <button type="button" className="lc-text" disabled={busy} onClick={()=>edit(undefined)}>{t("取消")}</button>
        <button className="lc-primary" disabled={busy||!submit}>{selected?t("保存名称"):t("创建空间")}</button>
      </div>
      {duplicate?<p role="alert">{t("已有同名空间，请换一个名称。")}</p>:!selected&&<p>{t("新空间只保存在本机，创建后会自动切换过去。")}</p>}
    </form>;
  }
  return <>
    <div className="lc-space-toolbar"><p>{t("共 {0} 个空间。切换空间后，设置和模块保持不变。",rows.length)}</p>
      {canCreate&&<button className="lc-primary" disabled={busy} onClick={()=>{type("");edit("new");}}><Plus size={16}/>{t("新建空间")}</button>}
    </div>
    {editing==="new"&&form()}
    <div className="lc-space-list">
      {rows.map(row=>{
        const personal=row.id==="personal",local=row.id===LOCAL_FILES;
        const Icon=local?FolderOpen:personal?UserRound:HardDrive;
        const label=personal?account.device?.spaceName||(owner?t("{0}的个人空间",owner):t("个人空间")):local?t("本地空间"):row.title;
        return <article key={row.id} aria-label={label} data-current={row.id===current}>
          <div className="lc-space-info">
            <span className="lc-space-avatar"><Icon size={21}/></span>
            <div>
              <h3>{label}{row.id===current&&<small>{t("当前空间")}</small>}</h3>
              <p>{local?t("打开这台设备上的 .cgraph 和 .cgraphx 文件"):<>
                {personal&&sync?<><Cloud size={14}/>{offline?t("联网后同步"):t("自动双向同步")}</>:t("仅保存在本机")}
                {row.canvases!=null&&" · "+t("{0} 幅画布",row.canvases)}
                {personal&&counts&&" · "+t("{0} 幅联图",counts.graph)+" · "+t("{0} 张卡片",counts.card)}
              </>}</p>
            </div>
            <div className="lc-space-actions">
              {personal&&account.workspaceAccess&&<ManageButton to="personal" className="lc-text">{t("预览")}</ManageButton>}
              {!personal&&!local&&canCreate&&<button className="lc-icon" aria-label={"重命名 "+label} title={t("重命名")} disabled={busy}
                onClick={()=>{type(row.title);edit(row.id);}}><Pencil size={16}/></button>}
              <button className="lc-text" aria-label={"进入 "+label} disabled={busy} onClick={()=>enter(row.id)}>{t("进入")}<ArrowRight size={15}/></button>
            </div>
          </div>
          {editing===row.id&&form()}
        </article>;
      })}
    </div>
    <Connection.Provider value={account}>
      <TeamList key={(account.device?.id||"guest")+revision} online={account.workspaceAccess&&!offline}/>
    </Connection.Provider>
    {!account.workspaceAccess&&account.device?.personal&&<ManageButton to="access" className="lc-text">{t("授权后在本机查看团队列表")}</ManageButton>}
  </>;
}
