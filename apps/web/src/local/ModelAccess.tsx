import {useCallback,useEffect,useRef,useState} from "react";
import {api,post} from "../api";
import {t} from "../i18n";
import {failure} from "./repository";
import "./modelAccess.css";

type Profile={revision:string;endpoint:string;model:string;unreadable?:false};
type Status={profile:Profile|{revision:string;unreadable:true}|null;persistent:boolean;account:boolean};
type Edit={op:"save";previous:string|null;endpoint:string;model:string;secret:string}|{op:"forget";previous:string};

function localOnly(){
  if(location.protocol!=="http:"||location.hostname!=="127.0.0.1"||window.CoGrowthNative){
    throw Error(t("请在本地版中配置自己的 API。"));
  }
}

export function useModelAccess(active:boolean){
  const [info,show]=useState<Status>();
  const [error,warn]=useState("");
  const [busy,wait]=useState(false);
  const [editing,edit]=useState(false);
  const current=useRef<AbortController|undefined>(undefined);
  const call=useCallback(async (change?:Edit)=>{
    current.current?.abort();
    const request=new AbortController();
    current.current=request;
    const options={signal:request.signal,redirect:"error" as const,cache:"no-store" as const,mode:"same-origin" as const};
    wait(true);warn("");
    try{
      localOnly();
      const result=change?await post<Status>("/model-access",change,options):await api<Status>("/model-access",options);
      if(request.signal.aborted)return;
      show(result);
      edit(false);
    }catch(e){
      if(request.signal.aborted)return;
      // Keep address and model editable on validation errors. Never retain the key.
      if(change?.op!=="save"||(e as {status?:number}).status!==400)show(undefined);
      warn(t(failure(e)));
    }finally{if(!request.signal.aborted)wait(false);}
  },[]);
  useEffect(()=>{
    show(undefined);edit(false);warn("");
    if(active)void call();
    return ()=>current.current?.abort();
  },[active,call]);
  const profile=info?.profile&&!info.profile.unreadable?info.profile:undefined;
  return {info,profile,busy,error,editing,edit,call,ready:active&&!editing&&!busy&&!error?profile:undefined};
}

export function ModelAccess({state,disabled=false,selected=false}:{
  state:ReturnType<typeof useModelAccess>;disabled?:boolean;selected?:boolean;
}){
  const {info,profile,busy,error,editing,edit,call}=state;
  const secret=useRef<HTMLInputElement>(null);
  const [removing,remove]=useState(false);
  const locked=busy||disabled;
  if(error&&!info)return <div className="lc-model-access"><p role="alert">{error}</p>
    <button disabled={locked} onClick={()=>void call()}>{t("重新读取设置")}</button></div>;
  if(!info)return <p className="lc-muted" role="status">{t("正在读取本机设置…")}</p>;
  const record=info.profile;
  const formVisible=editing||(!record&&selected);
  return <div className="lc-model-access">
    {record?.unreadable&&<p role="alert">{t("本机无法读取此配置。请重新填写，或移除这份配置。")}</p>}
    {profile&&!editing&&<div className="lc-model-recipient">
      <span>{selected?t("本次接收方"):t("已在本机配置")}</span>
      <strong dir="ltr" translate="no">{new URL(profile.endpoint).hostname}</strong>
      <span dir="ltr" translate="no">{profile.model}</span>
      <small dir="ltr" translate="no">{new URL(profile.endpoint).origin}<wbr/>{new URL(profile.endpoint).pathname}</small>
    </div>}
    {!formVisible&&!removing&&<div className="lc-buttons">
      <button type="button" disabled={locked} onClick={()=>edit(true)}>{record?t("更改 API 配置"):t("配置自己的 API")}</button>
      {record&&<button type="button" disabled={locked} onClick={()=>{edit(true);remove(true);}}>{t("移除配置")}</button>}
    </div>}
    {removing&&record?<div>
      <p>{t("移除后，这个身份在本机保存的 API 密钥将被删除。已生成的卡片会保留。")}</p>
      <div className="lc-buttons">
        <button type="button" disabled={locked} onClick={()=>{remove(false);edit(false);}}>{t("取消")}</button>
        <button type="button" className="lc-primary" disabled={locked} onClick={()=>{
          remove(false);void call({op:"forget",previous:record.revision});
        }}>{t("确认移除")}</button>
      </div>
    </div>:formVisible&&<form autoComplete="off" key={record?.revision??"new"} onSubmit={event=>{
      event.preventDefault();
      if(locked||!secret.current)return;
      const field=(name:string)=>(event.currentTarget.elements.namedItem(name) as HTMLInputElement).value.trim();
      void call({op:"save",previous:record?.revision??null,endpoint:field("endpoint"),model:field("model"),secret:secret.current.value});
      secret.current.value="";
    }}>
      <p>{t("使用兼容 Chat Completions 的服务。保存时不会联网。")}</p>
      {error&&<p role="alert">{error}</p>}
      <label className="lc-field">{t("服务地址")}
        <input type="url" name="endpoint" dir="ltr" disabled={locked} required maxLength={512}
          spellCheck={false} autoCapitalize="none" defaultValue={profile?.endpoint} placeholder="https://api.example.com/v1"/>
      </label>
      <label className="lc-field">{t("模型标识")}
        <input type="text" name="model" dir="ltr" disabled={locked} required maxLength={160}
          spellCheck={false} autoCapitalize="none" defaultValue={profile?.model} placeholder="model-name"/>
      </label>
      <label className="lc-field">{t("API 密钥")}
        <input type="password" ref={secret} dir="ltr" required autoComplete="new-password" disabled={locked}
          maxLength={2048} spellCheck={false} autoCapitalize="none" placeholder={record?t("修改配置时请重新输入"):undefined}/>
      </label>
      <p className="lc-muted">{info.persistent?t("密钥由当前 Windows 用户保护，仅保存在这台电脑。"):t("密钥仅在本次使用期间保留。")}
        {info.account?t("仅当前登录账号可用。"):t("仅当前独立本机库可用。")}</p>
      <div className="lc-buttons">
        {(record||!selected)&&<button type="button" disabled={locked} onClick={()=>void call()}>{t("取消")}</button>}
        <button type="submit" className="lc-primary" disabled={locked}>{busy?t("保存中…"):t("保存 API 配置")}</button>
      </div>
    </form>}
  </div>;
}
