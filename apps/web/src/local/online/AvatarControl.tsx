import "./avatar.css";
import {useEffect,useRef,useState} from "react";
import {Camera} from "lucide-react";
import {t} from "../../i18n";

// Upload only the rendered square. Neither the original file nor its camera metadata leaves the browser.
async function square(file:File){
  if(file.size>12*1024*1024||!["image/png","image/jpeg","image/webp"].includes(file.type))
    throw Error(t("请选择不超过 12 MB 的 JPG、PNG 或 WebP 图片。"));
  const bitmap=await createImageBitmap(file);
  try{
    const n=Math.min(bitmap.width,bitmap.height);
    if(!n||bitmap.width*bitmap.height>40_000_000)throw Error(t("图片尺寸过大或无效。"));
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=256;
    const c=canvas.getContext("2d")!;
    c.fillStyle="#fff";c.fillRect(0,0,256,256);
    c.drawImage(bitmap,(bitmap.width-n)/2,(bitmap.height-n)/2,n,n,0,0,256,256);
    return canvas.toDataURL("image/jpeg",.85);
  }finally{bitmap.close();}
}

export function AvatarControl({initial,name,save,disabled}:{
  initial:string|null;name:string;disabled?:boolean;
  save:(avatar:string|null,signal:AbortSignal)=>Promise<{avatar:string|null}>
}){
  const [avatar,set]=useState(initial);
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  const request=useRef<AbortController|null>(null);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(!request.current)set(initial);},[initial]);
  async function change(file:File|null){
    if(request.current||disabled)return;
    const ctrl=request.current=new AbortController();
    wait(true);fail("");
    try{
      const value=file?await square(file):null;
      ctrl.signal.throwIfAborted();
      const result=await save(value,ctrl.signal);
      if(result.avatar!==value)throw Error("avatar_mismatch");
      if(!ctrl.signal.aborted)set(result.avatar);
    }catch(e){
      if(!ctrl.signal.aborted)fail(e instanceof Error&&/12 MB|尺寸|dimensions/.test(e.message)
        ?e.message:t("头像未保存。请检查图片或连接后重试。"));
    }finally{
      if(!ctrl.signal.aborted){request.current=null;wait(false);}
    }
  }
  return <div className="account-avatar-picker">
    <button type="button" aria-label={t("更换头像")} title={t("更换头像")} disabled={disabled||busy}
      onClick={()=>input.current?.click()}>
      {avatar?<img alt={t("账号头像")} src={avatar}/>:<strong>{Array.from(name.trim())[0]||"?"}</strong>}
      <Camera size={14} aria-hidden="true"/>
    </button>
    <input type="file" ref={input} hidden accept="image/png,image/jpeg,image/webp" disabled={disabled||busy}
      onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void change(file);}}/>
    {avatar&&<button type="button" className="text-button" disabled={disabled||busy} onClick={()=>void change(null)}>{t("移除头像")}</button>}
    {busy&&<small role="status">{t("正在保存…")}</small>}
    {error&&<small role="alert">{error}</small>}
  </div>;
}
