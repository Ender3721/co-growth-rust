import {Download,Eye} from "lucide-react";
import {useEffect,useState} from "react";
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

const previewTypes:Record<string,string>={
  txt:"text/plain",md:"text/plain",csv:"text/plain",json:"text/plain",log:"text/plain",
  png:"image/png",jpeg:"image/jpeg",jpg:"image/jpeg",gif:"image/gif",webp:"image/webp",
  mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",mp4:"video/mp4",webm:"video/webm"
};
function FilePreview({blob,title}:{blob:Blob;title:string}){
  const [url,set]=useState(""),[text,read]=useState("");
  useEffect(()=>{
    let active=true;
    const src=URL.createObjectURL(blob);
    set(src);
    if(blob.type==="text/plain")void blob.slice(0,128*1024).text().then(value=>{if(active)read(value);});
    return ()=>{active=false;URL.revokeObjectURL(src);};
  },[blob]);
  if(!url)return null;
  const style={maxWidth:"100%",maxHeight:"50dvh",overflow:"auto"};
  return blob.type==="text/plain"?<><pre style={style}>{text}</pre>{blob.size>128*1024&&<small>{t("仅预览开头部分，保存后可查看完整文件。")}</small>}</>:
    blob.type.startsWith("image/")?<img alt={title} src={url} style={style}/>:
    blob.type.startsWith("audio/")?<audio controls src={url} style={style}/>:
    <video controls src={url} style={style}/>;
}

export default function Delivery({route}:{route:Location}){
  const {delivery,id,mode}=route;
  const item={id,target:delivery?.message+":"+delivery?.index};
  const read=useRemote<Pick<Snapshot,"snapshot">>(mode==="canvas"?{action:"friendCanvas",...item}:null);
  const submit=useSubmit();
  const [preview,show]=useState<Blob>();
  if(!delivery)return null;
  const {title,size}=delivery;
  if(mode==="canvas")return <>
    <h3>{title}</h3>
    <Status {...read}/>
    {read.data?.snapshot?.kind==="canvas"?<div className="lc-trace-article"><SharedSnapshot snapshot={read.data.snapshot} title={title}/></div>:
      read.data&&<p role="alert">{t("无法识别分享内容")}</p>}
  </>;
  const type=previewTypes[title.split(".").pop()!.toLowerCase()];
  function receive(save:boolean){
    void submit.run(async call=>{
      let blob=preview;
      if(!blob){
        const {bytes}=await call<{bytes:string}>({action:"friendFile",...item});
        const raw=atob(bytes);
        if(size!=null&&size!==raw.length)throw Error(t("附件大小不符，请重试。"));
        const data=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
        blob=new Blob([data],{type:type||"application/octet-stream"});
      }
      if(!save){show(blob);return;}
      if(await downloadFile(blob.slice(0,blob.size,"application/octet-stream"),safeName(title)))return t("已交给本机下载");
    });
  }
  return <div className="mg-card">
    <h3>{title}</h3>
    {size!=null&&<p>{mode==="fileCard"&&t("文件卡片")+" · "}{size.toLocaleString()} B</p>}
    <p>{t("请先核对发送人和文件名。收到的附件不会自动打开。")}</p>
    {size!=null&&size>32*1024*1024?<p>{t("附件超过本机单次接收的 32 MB 上限。")}</p>:
      <div className="mg-row">
        {!!type&&!preview&&<button disabled={submit.busy} onClick={()=>receive(false)}><Eye size={16}/>{t("预览")}</button>}
        <button className="mg-primary" disabled={submit.busy} onClick={()=>receive(true)}><Download size={16}/>{t("保存附件")}</button>
      </div>}
    {preview&&<FilePreview blob={preview} title={title}/>}
    <Status {...submit}/>
  </div>;
}
