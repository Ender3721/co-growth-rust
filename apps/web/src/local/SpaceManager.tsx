import {ManageButton,Status} from "./manage/controls";
import {useManager,useRemote,type Spaces} from "./manage/service";
import {roles,TeamView} from "./manage/Teams";
import {t} from "../i18n";
import type {AccountControls} from "./useAccount";
import {useEffect,useRef,useState} from "react";
import {ArrowRight,UsersRound,Cloud,RefreshCw,FolderOpen,HardDrive,Pencil,Plus,UserRound} from "lucide-react";
import type {Catalog, LocalCommand} from "./repository";
import {LOCAL_FILES} from "./cgraph/space";
import "./spaces.css";

type Props={
  account:AccountControls;counts:Catalog["counts"];spaces:Catalog["spaces"];current:string;owner?:string;
  canCreate:boolean;files:boolean;busy:boolean;sync:boolean;offline:boolean;
  enter:(id:string)=>void;run:(cmd:LocalCommand)=>void;
};
export function SpaceManager(props:Props){
  return <Directory key={props.account.device?.id||"local"} {...props}/>;
}
function Directory({account,counts,spaces,current,owner,canCreate,files,busy,sync,offline,enter,run}:Props){
  const {revision,refresh}=useManager();
  const online=!!account.device&&account.onlineAccess&&!offline;
  const workspaces=useRemote<Spaces>(online?"workspaces":null);
  const last=useRef(revision);
  useEffect(()=>{
    if(last.current!==revision){last.current=revision;workspaces.reload();}
  },[revision,workspaces.reload]);
  const personal=workspaces.data?.workspaces?.find(w=>w.type==="personal");
  const teams=workspaces.data?.workspaces?.filter(w=>w.type==="organization");
  const [preview,select]=useState(current);
  const team=teams?.find(w=>w.id===preview);
  const chosen=team||(preview==="personal"?personal:undefined);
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
  const selectedRow=rows.find(row=>row.id===preview);
  const localRows=rows.filter(row=>row.id!=="personal");
  const personalRow=rows.find(row=>row.id==="personal");
  function label(row:typeof rows[number]){
    return row.id==="personal"?personal?.name||account.device?.spaceName||(owner?t("{0}的个人空间",owner):t("个人空间")):
      row.id===LOCAL_FILES?t("本地空间"):row.title;
  }
  function status(row:typeof rows[number]){
    if(row.id===LOCAL_FILES)return t("打开这台设备上的 .cgraph 和 .cgraphx 文件");
    return <>{row.id==="personal"&&sync?<><Cloud size={14}/>{offline?t("联网后同步"):t("自动双向同步")}</>:t("仅保存在本机")}
      {row.canvases!=null&&" · "+t("{0} 幅画布",row.id==="personal"&&counts?counts.canvas:row.canvases)}</>;
  }
  function show(id:string){
    select(id);edit(undefined);
  }
  function spaceButton(row:typeof rows[number]){
    const Logo=row.id==="personal"?UserRound:row.id===LOCAL_FILES?FolderOpen:HardDrive;
    return <button key={row.id} type="button" aria-pressed={preview===row.id} className="lc-space-choice"
        onClick={()=>show(row.id)}>
      <Logo size={19}/>
      <span><strong>{label(row)}</strong><small>{row.id===current?t("当前空间"):status(row)}</small></span>
    </button>;
  }
  function enterButton(row:typeof rows[number]){
    return <button className="lc-primary" aria-label={t("进入 {0}",label(row))} disabled={busy}
      onClick={()=>enter(row.id)}>{t("进入")}<ArrowRight size={15}/></button>;
  }
  return <div className="lc-space-browser">
    <nav className="lc-space-tree" aria-label={t("选择要预览的空间")}>
      {personalRow&&spaceButton(personalRow)}
      {account.device&&<>
        <div className="lc-space-toolbar"><h3>{t("团队空间")}</h3>
          {online&&<button type="button" className="lc-icon" aria-label={t("刷新团队")} disabled={workspaces.busy}
            onClick={refresh}><RefreshCw size={16}/></button>}
        </div>
        {online?<><Status {...workspaces}/>
          {teams&&!teams.length&&<small>{t("暂未加入团队")}</small>}
          {teams?.map(item=><button type="button" key={item.id} aria-pressed={item.id===preview} className="lc-space-choice"
            onClick={()=>show(item.id)}>
            <UsersRound size={19}/><span><strong>{item.name}</strong><small>{t(roles[item.role])} · {t("{0} 位成员",item.member_count)}</small></span>
          </button>)}
          <ManageButton to="teams" className="lc-text"><Plus size={16}/>{t("创建或管理团队")}</ManageButton>
        </>:offline?<small>{t("联网后可查看团队")}</small>:
          <ManageButton to="access" className="lc-text">{t("管理联网权限")}</ManageButton>}
      </>}
      {(!!localRows.length||canCreate)&&<div className="lc-space-toolbar"><h3>{t("本机")}</h3>
        {canCreate&&<button type="button" className="lc-text" disabled={busy} onClick={()=>{type("");edit("new");}}><Plus size={16}/>{t("新建空间")}</button>}
      </div>}
      {localRows.map(spaceButton)}
    </nav>
    <div className="lc-space-detail">
      {editing==="new"&&form()}
      <div className="lc-space-toolbar">
        <small>{t(current===preview?"当前空间":"正在预览")}</small>
        <div className="lc-space-actions">
          {selectedRow&&selectedRow.id!=="personal"&&selectedRow.id!==LOCAL_FILES&&canCreate&&
            <button className="lc-icon" aria-label={t("重命名 {0}",label(selectedRow))} title={t("重命名")} disabled={busy}
              onClick={()=>{type(selectedRow.title);edit(selectedRow.id);}}><Pencil size={16}/></button>}
          {team?<ManageButton to={{page:"team",id:team.id}} className="lc-primary">{t("进入团队")}<ArrowRight size={15}/></ManageButton>:
            selectedRow&&enterButton(selectedRow)}
        </div>
      </div>
      {selectedRow&&editing===selectedRow.id&&form()}
      {chosen&&online?<section className="mg-dialog mg-body lc-space-panel" aria-label={t("空间预览")}>
        <TeamView key={chosen.id} team={chosen} reload={refresh}/>
      </section>:selectedRow?<article className="lc-space-info">
        <div><h3>{label(selectedRow)}</h3><p>{status(selectedRow)}</p>
          {selectedRow.id==="personal"&&counts&&<p>{t("{0} 幅联图",counts.graph)} · {t("{0} 张卡片",counts.card)}</p>}
          {selectedRow.id==="personal"&&online&&<Status {...workspaces}/>}
        </div>
      </article>:workspaces.busy?<Status {...workspaces}/>:<p>{t("未找到可访问的空间，请刷新列表。")}</p>}
    </div>
  </div>;
}
