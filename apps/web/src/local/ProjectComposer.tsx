import {t} from "../i18n";
import {useEffect,useRef,useState} from "react";
import {Plus,X} from "lucide-react";
import {failure,type LocalCommand,type Repository} from "./repository";

type Props={
  kind:"card"|"graph"; personal:boolean;
  repo:Repository;
  close:()=>void;
  created:()=>void;
};

export function ProjectComposer({kind,repo,close,created,personal}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const attempt=useRef<{repo:Repository;payload:string;id:string}|null>(null);
  const [title,setTitle]=useState(""),[body,write]=useState(""),[error,report]=useState("");
  const [busy,setBusy]=useState(false);
  const graph=kind==="graph";
  const members=body.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const invalid=graph&&(members.length<2||members.length>80||members.some(s=>s.length>240));
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return ()=>dialog.close();
  },[]);
  async function submit(){
    if(!title.trim()||invalid||busy)return;
    setBusy(true);report("");
    try{
      const command:LocalCommand=graph?{action:"newGraph",title:title.trim(),members}:{action:"newCard",title:title.trim(),content:body};
      // If the reply was lost, ask for the original receipt. A different
      // submission or a newly opened dialog is a new creation request.
      const payload=JSON.stringify(command);
      if(attempt.current?.repo!==repo||attempt.current.payload!==payload)
        attempt.current={repo,payload,id:crypto.randomUUID()};
      await repo.send(command,attempt.current.id);
      attempt.current=null;
      created();
    }catch(e){report(failure(e));setBusy(false);}
  }
  return <dialog className="lc-panel lc-compose" aria-labelledby="compose-title" ref={ref}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><h2 id="compose-title">{t(graph?"新建联图":"新建卡片")}</h2>
      <button className="lc-icon" aria-label={t("关闭")} disabled={busy} onClick={close}><X size={18}/></button></header>
    <form onSubmit={e=>{e.preventDefault();void submit();}}>
      <label className="lc-field">{t(graph?"联图标题":"卡片标题")}
        <input required maxLength={240} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/>
      </label>
      <label className="lc-field">{graph?t("节点标题"):t("卡片正文")}
        <textarea value={body} rows={7} disabled={busy} maxLength={graph?19280:100000}
          placeholder={graph?t("每行一个节点，按顺序连线"):t("写下想法或粘贴正文")} onChange={e=>write(e.target.value)}/>
      </label>
      {graph&&<p className="lc-muted">{t("每行新建一张卡片，按顺序连接。可填 2 到 80 行，每行最多 240 个字。")}</p>}
      <p className="lc-muted">{personal?t(graph?"先保存在本机，个人空间在线同步时会上传这张联图和节点内容。":"先保存在本机，个人空间在线同步时会上传这张卡片。"):t("只保存在当前本机空间。")}</p>
      {error&&<p role="alert">{error}</p>}
      <div className="lc-buttons">
        <button type="button" disabled={busy} onClick={close}>{t("取消")}</button>
        <button className="lc-primary" disabled={busy||!title.trim()||invalid}><Plus size={16}/>{t(graph?"创建联图":"创建卡片")}</button>
      </div>
    </form>
  </dialog>;
}
