import {useEffect,useState} from "react";
import {Pencil,Plus,Trash2} from "lucide-react";
import {t} from "../../i18n";
import {Confirm,Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit,type Location,type Spaces,type Workspace} from "./service";
import Agents from "./Agents";

type Provider={id:string;label:string;default_base_url:string;model_hint:string};
type ModelConnection={id:string;name:string;mode:string;provider:string;base_url:string;key_fingerprint?:string;
  status:string;is_default:number;models:{model_key:string;display_name:string;enabled:number}[]};
type Providers={providers:Provider[];secret_store_ready:boolean};
type List={connections:ModelConnection[];secret_store_ready:boolean};

function Editor({team,providers,initial,close}:{team:Workspace;providers:Provider[];initial?:ModelConnection;close:(saved:boolean)=>void}){
  const [provider,set]=useState(initial?.provider||providers[0].id);
  const current=providers.find(p=>p.id===provider);
  const [name,rename]=useState(initial?.name||"");
  const [url,change]=useState(initial?.base_url||current?.default_base_url||"");
  const [models,update]=useState(initial?.models.map(m=>m.model_key).join("\n")||"");
  const [preferred,prefer]=useState(!!initial?.is_default),[consent,agree]=useState(false);
  const [dirty,mark]=useState(false);
  const submit=useSubmit(),m=useManager();
  const keys=[...new Set(models.split(/[,，\n]/).map(v=>v.trim()).filter(Boolean))];
  useDraft(dirty);
  return <form className="mg-card" onChange={()=>mark(true)} autoComplete="off" onSubmit={e=>{
    e.preventDefault();
    const input=e.currentTarget.elements.namedItem("secret")as HTMLInputElement;
    if(!current||!consent||!input.value)return;
    const api_key=input.value.trim();input.value="";
    void submit.run(async call=>{
      const reply=await call<{id:string;secret_persisted:boolean;verified_models:string[]}>({
        action:initial?"changeConnection":"newConnection",confirmed:true,id:initial?.id,
        body:{team_id:team.id,name:name.trim(),provider,base_url:url.trim(),model_keys:keys,is_default:preferred,api_key}
      });
      if(!reply.secret_persisted||reply.verified_models.length!==keys.length)throw Error(t("请重新读取并核对连接状态。"));
      m.refresh();close(true);
    });
  }}>
    <h3>{t(initial?"更新模型连接":"新建模型连接")} · {team.name}</h3>
    <div className="mg-grid">
      <label>{t("连接名称")}<input required minLength={2} maxLength={120} value={name} disabled={submit.busy} onChange={e=>rename(e.target.value)}/></label>
      <label>{t("服务商")}<select value={provider} disabled={submit.busy} onChange={e=>{
        const p=providers.find(v=>v.id===e.target.value)!;
        set(p.id);change(p.default_base_url);agree(false);
        const field=e.target.form?.elements.namedItem("secret") as HTMLInputElement|null;
        if(field)field.value="";
      }}>{providers.map(p=><option key={p.id} value={p.id}>{t(p.label)}</option>)}</select></label>
    </div>
    <label>{t("接口地址")}<input type="url" required maxLength={2048} value={url} placeholder="https://" disabled={submit.busy}
      onChange={e=>{change(e.target.value);agree(false);}}/></label>
    <label>{t("模型 ID，每行一个")}<textarea value={models} required placeholder={t(current?.model_hint||"模型 ID")} disabled={submit.busy}
      onChange={e=>{update(e.target.value);agree(false);}}/></label>
    <label>{t(initial?"重新输入服务商密钥":"服务商密钥")}
      <input type="password" name="secret" required minLength={8} maxLength={500} disabled={submit.busy} autoComplete="new-password"/></label>
    <label className="mg-check"><input type="checkbox" checked={preferred} disabled={submit.busy} onChange={e=>prefer(e.target.checked)}/>{t("设为空间默认连接")}</label>
    <label className="mg-check"><input type="checkbox" checked={consent} disabled={submit.busy} onChange={e=>agree(e.target.checked)}/>
      <span>{t("我信任这个地址，同意在当前空间加密保存密钥并逐个验证 {0} 个模型。验证可能产生费用。",keys.length)}
        {team.type==="organization"&&<b> {t("团队成员将能使用此连接。")}</b>}</span>
    </label>
    <Status {...submit}/>
    <div className="mg-row mg-end">
      <button type="button" disabled={submit.busy} onClick={()=>{if(!dirty||confirm(t("放弃未保存的修改？")))close(false);}}>{t("取消")}</button>
      <button className="mg-primary" disabled={!consent||!name.trim()||!keys.length||keys.length>30||submit.busy}>
        {t("验证并保存")}</button>
    </div>
  </form>;
}
function ModelList({team,providers,hold}:{team:Workspace;providers:Providers;hold:(value:boolean)=>void}){
  const list=useRemote<List>({action:"aiConnections",query:{team_id:team.id}});
  const [edit,select]=useState<ModelConnection|"new"|null>(null),[remove,ask]=useState<ModelConnection>();
  const [saved,note]=useState(false),submit=useSubmit(),m=useManager();
  const allowed=team.role==="owner"||team.role==="admin";
  const ready=providers.secret_store_ready&&providers.providers.length>0&&list.data?.secret_store_ready;
  useEffect(()=>{hold(!!edit);return()=>hold(false);},[edit,hold]);
  if(edit)return <Editor team={team} providers={providers.providers} initial={edit==="new"?undefined:edit}
    close={ok=>{select(null);note(ok);if(ok)list.reload();}}/>;
  return <>
    <div className="mg-between">
      <h3>{team.name}</h3>
      {allowed&&<button className="mg-primary" disabled={!ready} onClick={()=>{submit.clear();select("new");}}><Plus size={15}/>{t("新建模型连接")}</button>}
    </div>
    {!allowed&&<p>{t("只有负责人和管理员可以修改模型连接。")}</p>}
    {list.data&&!ready&&<p>{t("服务器暂未启用账号密钥保管。本机模型配置仍可使用。")}</p>}
    {saved&&<p role="status" className="mg-ok">{t("已通过验证并保存到当前空间。")}</p>}
    <Status {...list}/><Status {...submit}/>
    {list.data&&!list.data.connections.length&&<p>{t("当前空间还没有模型连接。")}</p>}
    {list.data?.connections.map(c=><section className="mg-card" key={c.id}>
      <h3>{c.name}{!!c.is_default&&<small>{t("默认")}</small>}</h3>
      <p className="mg-note">{c.base_url} · {c.status==="active"?t("可用"):t("未启用")}</p>
      <p>{c.models.map(v=>v.model_key).join(" · ")}</p>
      {allowed&&c.mode==="byok"&&<div className="mg-row">
        <button disabled={!ready} onClick={()=>{submit.clear();select(c);}}><Pencil size={15}/>{t("编辑")}</button>
        <button className="mg-danger" onClick={()=>{submit.clear();ask(c);}}><Trash2 size={15}/>{t("删除")}</button>
      </div>}
    </section>)}
    {remove&&<Confirm title={t("删除模型连接")} close={()=>ask(undefined)} action="删除" disabled={submit.busy}
      confirm={()=>submit.run(async call=>{
        await call({action:"removeConnection",confirmed:true,id:remove.id});
        ask(undefined);note(false);list.reload();m.refresh();return t("已删除模型连接");
      })}>
      <p>{team.name} · {remove.name}</p><p>{t("删除后，当前空间的成员将无法继续用这个连接提问。")}</p><Status {...submit}/>
    </Confirm>}
  </>;
}

function Models(){
  const spaces=useRemote<Spaces>("workspaces"),providers=useRemote<Providers>("aiProviders");
  const [selected,choose]=useState(""),[editing,hold]=useState(false);
  const teams=spaces.data?.workspaces.filter(w=>!w.shared_personal);
  const team=teams?.find(w=>w.id===selected)||teams?.find(w=>w.type==="personal")||teams?.[0];
  return <>
    <p className="mg-note">{t("这里的连接跟随账号和空间。本机模型的密钥仍由本机单独管理。")}</p>
    <Status {...spaces}/><Status {...providers}/>
    {teams&&teams.length>1&&<label>{t("空间")}<select disabled={editing} value={team?.id} onChange={e=>choose(e.target.value)}>
      {teams.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}</select></label>}
    {team&&providers.data&&<ModelList hold={hold} key={team.id} team={team} providers={providers.data}/>}
  </>;
}
export default function Connections({route}:{route:Location}){
  return route.page==="providers"?<Models/>:<Agents keyMode={route.page==="keys"}/>;
}
