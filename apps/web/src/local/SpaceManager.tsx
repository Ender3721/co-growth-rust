import {t} from "../i18n";
import {useState} from "react";
import {ArrowRight,Cloud,FolderOpen,HardDrive,Pencil,Plus,UserRound} from "lucide-react";
import type {Catalog, LocalCommand} from "./repository";
import {LOCAL_FILES} from "./cgraph/space";
import "./spaces.css";

type Props={
  spaces:Catalog["spaces"];current:string;owner?:string;
  canCreate:boolean;files:boolean;busy:boolean;sync:boolean;offline:boolean;
  enter:(id:string)=>void;run:(cmd:LocalCommand)=>void;
};
export function SpaceManager({spaces,current,owner,canCreate,files,busy,sync,offline,enter,run}:Props){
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
        const label=personal?(owner?t("{0}的个人空间",owner):t("个人空间")):local?t("本地空间"):row.title;
        return <article key={row.id} aria-label={label} data-current={row.id===current}>
          <div className="lc-space-info">
            <span className="lc-space-avatar"><Icon size={21}/></span>
            <div>
              <h3>{label}{row.id===current&&<small>{t("当前空间")}</small>}</h3>
              <p>{local?t("打开这台设备上的 .cgraph 和 .cgraphx 文件"):<>
                {personal&&sync?<><Cloud size={14}/>{offline?t("联网后同步"):t("自动双向同步")}</>:t("仅保存在本机")}
                {row.canvases!=null&&" · "+t("{0} 幅画布",row.canvases)}
              </>}</p>
            </div>
            <div className="lc-space-actions">
              {!personal&&!local&&canCreate&&<button className="lc-icon" aria-label={"重命名 "+label} title={t("重命名")} disabled={busy}
                onClick={()=>{type(row.title);edit(row.id);}}><Pencil size={16}/></button>}
              <button className="lc-text" aria-label={"进入 "+label} disabled={busy} onClick={()=>enter(row.id)}>{t("进入")}<ArrowRight size={15}/></button>
            </div>
          </div>
          {editing===row.id&&form()}
        </article>;
      })}
    </div>
  </>;
}
