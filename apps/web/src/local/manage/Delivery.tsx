import {Download} from "lucide-react";
import {downloadFile} from "../../nativeFiles";
import {t} from "../../i18n";
import {SharedSnapshot,type Snapshot} from "../online/SharedSnapshot";
import {Status} from "./controls";
import {useRemote,useSubmit,type Location} from "./service";

function safeName(title:string){
  const name=title.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g,"_").trim().replace(/[. ]+$/,"").slice(0,170);
  if(!name)return "attachment.bin";
  return /\.(exe|cmd|bat|scr|msi|ps1|lnk|hta|reg|url|js|vbs|wsf|com|scf)$/i.test(name)?name+".bin":name;
}

export default function Delivery({route}:{route:Location}){
  const {delivery,id,mode}=route;
  const item={id,target:delivery?.message+":"+delivery?.index};
  const read=useRemote<Pick<Snapshot,"snapshot">>(mode==="canvas"?{action:"friendCanvas",...item}:null);
  const submit=useSubmit();
  if(!delivery)return null;
  const {title,size}=delivery;
  if(mode==="canvas")return <>
    <h3>{title}</h3>
    <Status {...read}/>
    {read.data?.snapshot?.kind==="canvas"?<div className="lc-trace-article"><SharedSnapshot snapshot={read.data.snapshot} title={title}/></div>:
      read.data&&<p role="alert">{t("无法识别分享内容")}</p>}
  </>;
  return <div className="mg-card">
    <h3>{title}</h3>
    {size!=null&&<p>{size.toLocaleString()} B</p>}
    <p>{t("请先核对发送人和文件名。收到的附件不会自动打开。")}</p>
    {size!=null&&size>32*1024*1024?<p>{t("附件超过本机单次接收的 32 MB 上限。")}</p>:
      <button className="mg-primary" disabled={submit.busy} onClick={()=>submit.run(async call=>{
        const {bytes}=await call<{bytes:string}>({action:"friendFile",...item});
        const raw=atob(bytes);
        if(size!=null&&size!==raw.length)throw Error(t("附件大小不符，请重试。"));
        const data=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
        if(await downloadFile(new Blob([data],{type:"application/octet-stream"}),safeName(title)))return t("已交给本机下载");
      })}><Download size={16}/>{t("保存附件")}</button>}
    <Status {...submit}/>
  </div>;
}
