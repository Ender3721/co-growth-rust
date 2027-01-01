import {useEffect,useState} from "react";
import {Check,Copy,Eye,EyeOff,KeyRound,RefreshCw} from "lucide-react";
import {AgentScopePicker,agentScopeOptions} from "../../AgentScopePicker";
import {normalizeAgentDeviceCode,validAgentDeviceCode} from "../../agentDeviceCode";
import {intlLocale,t} from "../../i18n";
import {Confirm,Status,Tabs,useDraft} from "./controls";
import {useRemote,useSubmit} from "./service";

type Grant={connection_id:string;name:string;display_no?:number;scopes:string[];
  expires_at:string;claimed_at:string|null;revoked_at:string|null;pairing_expires_at:string|null;
  canvas_binding?:{title?:string;permission:string}|null};
type Created={connection_id:string;token?:string;pairing_code?:string};
const labels={key:"生成 API 密钥",pair:"一次性配对",approve:"确认设备码",list:"管理连接"};
type Mode=keyof typeof labels;
const label=(s:string)=>t(agentScopeOptions.find(x=>x[0]===s)?.[1]||s);
const obsolete=(c:Grant)=>!!c.revoked_at||Date.parse(c.expires_at)<=Date.now()||(!c.claimed_at&&!!c.pairing_expires_at&&Date.parse(c.pairing_expires_at)<=Date.now());
function OneTime({receipt,finish}:{receipt:Created;finish:()=>void}){
  const [reveal,show]=useState(false),[copied,mark]=useState(false),[error,warn]=useState(false);
  const value=receipt.token||"https://co-growth.cn/api/agent/bootstrap#pair="+receipt.pairing_code;
  useEffect(()=>{
    const hide=()=>show(false);
    window.addEventListener("blur",hide);document.addEventListener("visibilitychange",hide);
    return()=>{window.removeEventListener("blur",hide);document.removeEventListener("visibilitychange",hide);};
  },[]);
  return <section className="mg-card">
    <h3><KeyRound size={18}/>{t(receipt.token?"密钥只显示这一次":"配对链接在 10 分钟内有效")}</h3>
    <p>{t(receipt.token?"请保存在密码管理器中。关闭后无法再次读取，可在管理连接中撤销。":"只交给你信任的智能体。首次领取后链接失效。")}</p>
    <input type={reveal?"text":"password"} spellCheck={false} className="mg-mono" aria-label={t(receipt.token?"新密钥":"配对链接")}
      autoComplete="off" readOnly value={value} onFocus={e=>e.currentTarget.select()}/>
    <div className="mg-row">
      <button onClick={()=>show(!reveal)}>{reveal?<EyeOff size={15}/>:<Eye size={15}/>}{t(reveal?"隐藏":"显示")}</button>
      <button onClick={async()=>{try{await navigator.clipboard.writeText(value);mark(true);warn(false);}catch{warn(true);}}}>
        {copied?<Check size={15}/>:<Copy size={15}/>}{t(copied?"已复制":"复制")}</button>
      <button className="mg-primary" onClick={finish}>{t("已保存，关闭")}</button>
    </div>
    {error&&<p role="alert">{t("无法写入剪贴板。可选中上方内容手动复制。")}</p>}
  </section>;
}
function Create({mode,finish,markDirty}:{mode:Exclude<Mode,"list">;finish:()=>void;markDirty:(v:boolean)=>void}){
  const [name,set]=useState(""),[days,expire]=useState("30"),[code,change]=useState("");
  const [scopes,pick]=useState<string[]>(["context:read"]),[consent,agree]=useState(false);
  const [receipt,result]=useState<Created>();
  const submit=useSubmit();
  const dirty=!!name||!!code||days!=="30"||scopes.join(",")!=="context:read"||consent;
  useDraft(dirty&&!submit.message);
  useEffect(()=>{markDirty(dirty&&!submit.message);return()=>markDirty(false);},[dirty,submit.message,markDirty]);
  if(receipt)return <OneTime receipt={receipt} finish={finish}/>;
  const approve=mode==="approve";
  return <form className="mg-stack" autoComplete="off" onSubmit={e=>{
    e.preventDefault();
    if(!consent||!scopes.length)return;
    void submit.run(async call=>{
      const data=await call<Created>({action:approve?"approveAgent":mode==="key"?"newApiKey":"pairAgent",confirmed:true,
        body:{name:name.trim(),scopes,expires_in_days:Number(days),...(approve?{user_code:normalizeAgentDeviceCode(code)}:{})}});
      change("");
      if(approve){set("");agree(false);return t("设备已授权，可在管理连接中查看。");}
      if(!data.token&&!data.pairing_code)throw Error(t("未收到新凭据，请先检查连接列表。"));
      result(data);
    });
  }}>
    <p className="mg-note">{t(mode==="key"?"给外部程序访问 Co-Growth 的凭据。可在管理连接中撤销。":approve?"只确认你刚在自己的设备上发起的请求。":"生成一个只可领取一次的智能体配对链接。")}</p>
    <div className="mg-grid">
      <label>{t("连接名称")}<input required maxLength={120} value={name} disabled={submit.busy} onChange={e=>set(e.target.value)}/></label>
      <label>{t("有效天数")}<input type="number" required min={1} max={90} step={1} value={days} disabled={submit.busy} onChange={e=>{expire(e.target.value);agree(false);}}/></label>
    </div>
    {approve&&<label>{t("12 位设备码")}<input value={code} type="text" autoComplete="off" required maxLength={40} spellCheck={false}
      disabled={submit.busy} onChange={e=>{change(e.target.value);agree(false);}}/></label>}
    <AgentScopePicker value={scopes} disabled={submit.busy} onChange={v=>{pick(v);agree(false);}}/>
    <label className="mg-check"><input type="checkbox" checked={consent} disabled={submit.busy} onChange={e=>agree(e.target.checked)}/>
      {t("我已核对接收方、有效期和权限。")} {scopes.includes("ai:use")&&t("调用会消耗我的 AI 额度。")}</label>
    <Status {...submit}/>
    <div><button className="mg-primary" disabled={!consent||!scopes.length||!name.trim()||approve&&!validAgentDeviceCode(code)||submit.busy}>{t(labels[mode])}</button></div>
  </form>;
}

function Item({c,reload}:{c:Grant;reload:()=>void}){
  const [edit,start]=useState<"scopes"|"name"|null>(null),[remove,ask]=useState(false);
  const [name,rename]=useState(c.name),[scopes,pick]=useState(c.scopes);
  const submit=useSubmit(),ended=obsolete(c),id=c.connection_id;
  const status=c.revoked_at?"已撤销":ended?"已过期":c.claimed_at?"已连接":"等待领取";
  return <section className="mg-card">
    <div className="mg-between"><h3>{c.display_no&&"#"+c.display_no+" "}{c.name}</h3><b>{t(status)}</b></div>
    <p className="mg-note">{t("到期时间")} · {new Date(c.expires_at).toLocaleString(intlLocale())}</p>
    {c.canvas_binding?<p>{t("绑定画布")} · {c.canvas_binding.title||t("未命名画布")} · {t(c.canvas_binding.permission==="write"?"可编辑":"只读")}</p>:<p>{c.scopes.map(label).join(" · ")}</p>}
    {edit==="name"&&<label>{t("连接名称")}<input maxLength={120} value={name} onChange={e=>rename(e.target.value)}/></label>}
    {edit==="scopes"&&<AgentScopePicker value={scopes} onChange={pick} disabled={submit.busy}/>}
    <Status {...submit}/>
    {edit?<div className="mg-row">
      <button disabled={submit.busy} onClick={()=>{start(null);pick(c.scopes);rename(c.name);}}>{t("取消")}</button>
      <button className="mg-primary" disabled={submit.busy||!name.trim()||!scopes.length} onClick={()=>submit.run(async call=>{
        await call({action:edit==="scopes"?"agentScopes":"renameAgent",id,confirmed:true,body:edit==="scopes"?{scopes}:{name:name.trim()}});
        start(null);reload();return t("已保存");
      })}>{t(edit==="scopes"?"确认变更权限":"保存名称")}</button>
    </div>:<div className="mg-row">
      {!ended&&<button onClick={()=>start("name")}>{t("改名")}</button>}
      {!ended&&c.claimed_at&&!c.canvas_binding&&<button onClick={()=>start("scopes")}>{t("更改权限")}</button>}
      <button className="mg-danger" onClick={()=>{submit.clear();ask(true);}}>{t(ended?"删除记录":"撤销授权")}</button>
    </div>}
    {remove&&<Confirm title={t(ended?"删除记录":"撤销授权")} disabled={submit.busy} close={()=>ask(false)}
      action={ended?"删除":"撤销授权"} confirm={()=>submit.run(async call=>{
        await call({action:ended?"clearAgent":"forgetAgent",id,confirmed:true});ask(false);reload();
      })}>
      <p>{c.name} · {t(ended?"仅删除这条失效的连接记录。":"撤销后，该连接将不能继续访问账号。")}</p><Status {...submit}/>
    </Confirm>}
  </section>;
}
function List(){
  const read=useRemote<{connections:Grant[]}>("agents");
  const [query,search]=useState("");
  const list=read.data?.connections.filter(c=>c.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="mg-row">
      <input type="search" value={query} onChange={e=>search(e.target.value)} className="mg-grow" aria-label={t("查找连接")} placeholder={t("查找连接")}/>
      <button disabled={read.busy} onClick={read.reload}><RefreshCw size={15}/>{t("刷新")}</button>
    </div>
    <Status {...read}/>
    {list&&!list.length&&<p>{t("没有符合条件的连接。")}</p>}
    {list?.map(c=><Item key={c.connection_id+JSON.stringify([c.scopes,c.name,c.revoked_at])} c={c} reload={read.reload}/>)}
  </>;
}
export default function Agents({keyMode}:{keyMode:boolean}){
  const [mode,set]=useState<Mode>(keyMode?"key":"list"),[dirty,mark]=useState(false);
  return <>
    <Tabs labels={labels} value={mode} change={v=>{if(v!==mode&&(!dirty||confirm(t("放弃未保存的修改？"))))set(v);}}/>
    {mode==="list"?<List/>:<Create key={mode} mode={mode} finish={()=>set("list")} markDirty={mark}/>}
  </>;
}
