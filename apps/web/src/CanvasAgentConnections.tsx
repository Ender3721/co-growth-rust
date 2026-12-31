import {SpeakerGem} from "./agentMarks";
import {connectionSpeaker} from "./conversationMarks";
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {agentConnectionColor,agentLabel,agentNumber} from "./canvasAgentIdentity";
export {agentConnectionColor} from "./canvasAgentIdentity";
import {AgentListenerSettings} from "./AgentListenerSettings";
import { BottomNotice } from "./BottomNotice";
import { Plus, X } from "lucide-react";
import { api, apiServerIdentity, post, session } from "./api";
import { agentCanvasError, type AgentCanvasBinding, type useCanvasAgents } from "./AgentCanvasAccess";
import { t } from "./i18n";
import { agentConnectInstructions, type CanvasCredential } from "./agentConnectInstructions";

export function CanvasTitle({title,canEdit,onChange}:{title:string;canEdit:boolean;onChange:(title:string)=>void}) {
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(title);
  const cancel=useRef(false);
  function finish(){
    if(!cancel.current && canEdit && draft.trim()) onChange(draft.trim());
    cancel.current=false;setEditing(false);
  }
  return editing && canEdit ? <input className="canvas-title-edit" aria-label={t("画布标题")} autoFocus maxLength={200} value={draft}
    onFocus={e=>e.currentTarget.select()} onChange={e=>setDraft(e.target.value)} onBlur={finish}
    onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}if(e.key==="Escape"){e.stopPropagation();cancel.current=true;e.currentTarget.blur();}}}/>
    : <button type="button" className="canvas-title-button" disabled={!canEdit} title={t("点击修改画布名")} aria-label={t("修改画布名：{0}",title)} onClick={()=>{setDraft(title);setEditing(true);}}>{title||t("无标题")}</button>;
}

type Connection={pairing_version?:string|null;scopes?:string[];connection_id:string;display_no?:number;name:string;expires_at:string;claimed_at:string|null;revoked_at:string|null;canvas_binding?:AgentCanvasBinding|null};
type Props={canvasId:string;canvasTitle:string;canEdit:boolean;value:ReturnType<typeof useCanvasAgents>};
type DialogAccess = { canEdit: boolean; busy: boolean };
const usable=(row:Connection)=>!row.revoked_at&&!!row.claimed_at&&new Date(row.expires_at).getTime()>Date.now();
const listeningStatus=(row:{listener_state?:string|null;receiver_online?:boolean;handshake_at?:string|null})=>t(row.listener_state==="paused"?"监听已暂停":row.listener_state==="suggested"?"建议换会话":row.receiver_online?"正在接收":row.handshake_at?"已握手":"等待 Agent 握手");

export function CanvasAgentConnections(props:Props){
  const [open,setOpen]=useState(false),[selected,setSelected]=useState("");
  const trigger=useRef<HTMLButtonElement|null>(null);
  const {value,canEdit}=props;
  const active=value.rows.filter(row=>row.enabled&&row.usable);
  const hintId=useId();
  const [hint,setHint]=useState<{id:string;style:CSSProperties}|null>(null);
  const hinted=hint&&active.find(row=>row.connection_id===hint.id);
  function showHint(button:HTMLButtonElement,id:string){
    const bounds=button.getBoundingClientRect();
    const alignRight=bounds.left+bounds.width/2>window.innerWidth/2;
    const offset=Math.max(8,alignRight?window.innerWidth-bounds.right:bounds.left);
    setHint({id,style:{
      [alignRight?"right":"left"]:offset,
      maxWidth:Math.min(280,window.innerWidth-offset-8),
      ...(bounds.bottom<window.innerHeight/2?{top:bounds.bottom+6}:{bottom:window.innerHeight-bounds.top+6})
    }});
  }
  useEffect(()=>{
    if(!hint)return;
    const dismiss=()=>setHint(null);
    window.addEventListener("scroll",dismiss,true);
    window.addEventListener("resize",dismiss);
    return ()=>{window.removeEventListener("scroll",dismiss,true);window.removeEventListener("resize",dismiss);};
  },[hint]);
  const [greeting,setGreeting]=useState("");
  const seen=useRef(new Map<string,string|null>()), openedAt=useRef(Date.now());
  useEffect(()=>{
    const names:string[]=[];
    for(const row of value.rows){
      const at=row.handshake_at||null;
      if(at && row.enabled && row.usable && seen.current.get(row.connection_id)!==at
        && (seen.current.has(row.connection_id)||Date.parse(at)>=openedAt.current)) names.push(agentLabel(row));
      seen.current.set(row.connection_id,at);
    }
    if(names.length)setGreeting(t("{0} 已握手，画布连接成功。",names.join("、")));
  },[value.rows]);
  useEffect(()=>{if(greeting){const timer=window.setTimeout(()=>setGreeting(""),8000);return()=>clearTimeout(timer);}},[greeting]);
  if(!canEdit&&!active.length&&!value.error)return null;
  return <div className="canvas-agent-connections" role="group" aria-label={t("画布 Agent 连接")}>
    {active.map(row=><button key={row.connection_id} type="button" className="canvas-agent-circle is-connected"
      style={{"--agent-color":agentConnectionColor(row.connection_id,row.display_no)} as CSSProperties}
      aria-label={`${agentLabel(row)} · ${listeningStatus(row)}`} aria-describedby={hinted===row?hintId:undefined}
      onPointerEnter={e=>{if(e.pointerType!=="touch")showHint(e.currentTarget,row.connection_id);}}
      onPointerLeave={e=>{if(!e.currentTarget.matches(":focus-visible"))setHint(null);}}
      onFocus={e=>{if(e.currentTarget.matches(":focus-visible"))showHint(e.currentTarget,row.connection_id);}}
      onBlur={()=>setHint(null)} onKeyDown={e=>{if(e.key==="Escape")setHint(null);}}
      onClick={e=>{setHint(null);trigger.current=e.currentTarget;setSelected(row.connection_id);setOpen(true);}}>
      <SpeakerGem person={connectionSpeaker(row.connection_id,row.name,row.display_no)}/>{agentNumber(row).replace(/^A-/,"")}
    </button>)}
    {hint&&hinted&&!open&&createPortal(<div id={hintId} role="tooltip" className="canvas-group-point-tooltip" style={hint.style}>
      {agentLabel(hinted)} · {hinted.permission==="read"?t("只读画布"):t("读取与编辑画布、写入协作轨迹")}
    </div>,document.body)}
    {canEdit&&<button type="button" className="canvas-agent-circle canvas-agent-add" aria-label={t("连接 Agent")} title={t("连接 Agent")} onClick={e=>{trigger.current=e.currentTarget;setSelected("");setOpen(true);}}><Plus size={17}/></button>}
    {value.error&&<small className="canvas-agent-error" role="status">{value.error}</small>}
    {greeting&&!open&&<BottomNotice order={openedAt.current}><div className="toast canvas-overlay-toast" role="status">{greeting}</div></BottomNotice>}
    {open&&createPortal(<CanvasAgentDialog key={props.canvasId} {...props} selectedId={selected} onClose={()=>{setOpen(false);trigger.current?.focus();}}/>,document.body)}
  </div>;
}

function CanvasAgentDialog({canvasId,canvasTitle,canEdit,value,selectedId,onClose}:Props&{selectedId:string;onClose:()=>void}){
  const [connections,setConnections]=useState<Connection[]>([]),[selected,setSelected]=useState(selectedId),[mode,setMode]=useState<"existing"|"new">("existing");
  const [permission,setPermission]=useState<"read"|"write">("read"),[name,setName]=useState(t("画布 Agent")),[days,setDays]=useState(1);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [created,setCreated]=useState<CanvasCredential|null>(null);
  const [rename,setRename]=useState<string|null>(null);
  useEffect(()=>{setRename(null);},[selected]);
  const [newKind,setNewKind]=useState<"pairing"|"key"|"trusted">("pairing");
  const token=useRef(session.token).current,dialog=useRef<HTMLDivElement>(null);
  // A response from an earlier grant must stay stale even if editing is granted again.
  const activeAccess = useRef<DialogAccess | null>(null);
  const loadId=useRef(0);
  const current = useCallback((access: DialogAccess | null): access is DialogAccess =>
    access !== null && access === activeAccess.current && session.token === token, [token]);
  const row=connections.find(item=>item.connection_id===selected);
  const live=value.rows.find(item=>item.connection_id===selected);
  const foreign=value.rows.find(item=>item.connection_id===selected&&!item.can_manage);
  const binding=row?.canvas_binding;
  const activeOnCanvas = useCallback((item:Connection) => item.canvas_binding?.canvas_id===canvasId &&
    item.canvas_binding.enabled && !item.revoked_at && Date.parse(item.expires_at)>Date.now(), [canvasId]);
  const secret = canEdit && session.token===token && created?.connection_id===selected && (!row||activeOnCanvas(row)) ? created : null;
  const canResume = canEdit && Boolean(row?.claimed_at && activeOnCanvas(row));
  const canReissue = (item:Connection) => activeOnCanvas(item) && !item.canvas_binding?.trusted_device && item.scopes?.length===0;
  const load = useCallback(async (access = activeAccess.current) => {
    if (!current(access) || !access.canEdit) return;
    const requestId=++loadId.current;
    const latest = () => current(access) && requestId === loadId.current;
    try{
      const data=await api<{connections:Connection[]}>("/agent/connections");
      if(latest()){
        setConnections(data.connections);
        setCreated(prior=>{
          if(!prior)return null;
          const found=data.connections.find(item=>item.connection_id===prior.connection_id);
          if(!found||!activeOnCanvas(found))return null;
          if(!prior.pairing_code)return prior;
          const finished=prior.pairing_version?found.pairing_version!==prior.pairing_version:Boolean(found.claimed_at);
          return finished?null:prior;
        });
      }
    }
    catch(e){if(latest())setError(agentCanvasError(e));}
    finally{if(latest())setLoading(false);}
  }, [activeOnCanvas, current]);
  useLayoutEffect(() => {
    const access = { canEdit, busy: false };
    activeAccess.current = access;
    setBusy(false);
    setError("");
    setNotice("");
    setLoading(canEdit);
    if (canEdit) {
      void load(access);
    } else {
      setConnections([]);
      setCreated(null);
      setRename(null);
      setMode("existing");
    }
    return () => { activeAccess.current = null; };
  }, [canEdit, load]);
  useEffect(() => {
    if (!canEdit || !created?.pairing_code) return;
    const access = activeAccess.current;
    const timer = window.setInterval(() => void load(access), 5000);
    return () => clearInterval(timer);
  }, [canEdit, created?.pairing_code, load]);
  const checkIdentity = useEffectEvent(() => {
    if (session.token !== token) { setCreated(null); onClose(); }
  });
  useEffect(() => {
    dialog.current?.focus();
    window.addEventListener("storage", checkIdentity);
    window.addEventListener("focus", checkIdentity);
    return () => {
      window.removeEventListener("storage", checkIdentity);
      window.removeEventListener("focus", checkIdentity);
    };
  }, []);
  useEffect(()=>{setPermission(binding?.permission||foreign?.permission||"read");},[selected,binding?.revision,binding?.permission,foreign?.permission]);
  async function save(id:string,revision:number,enabled:boolean){
    await api(`/agent/connections/${id}/canvas`,{method:"PUT",body:JSON.stringify({canvas_id:canvasId,permission,enabled,expected_revision:revision})});
  }
  async function reloadWithNotice(access: DialogAccess, message: string) {
    await load(access);
    if (current(access)) setNotice(message);
  }
  async function act(create=false,enabled=true){
    const access = activeAccess.current;
    if(!current(access)||access.busy||!access.canEdit)return;
    access.busy=true;setBusy(true);setError("");setNotice("");
    let issued:NonNullable<typeof created>|null=null;
    try{
      if(create){
        issued=await post<CanvasCredential>("/agent/canvas-pairings",{canvas_id:canvasId,permission,name:name.trim(),credential_type:newKind,...(newKind==="trusted"?{}:{expires_in_days:days})});
        if(!(issued?.token||issued?.pairing_code)||!issued.connection_id)throw new Error(t("创建连接失败"));
        if(!current(access)) {await api(`/agent/connections/${issued.connection_id}`,{method:"DELETE"});return;}
        if(issued.pairing_code)issued.expiresAt=Date.now()+(issued.pairing_expires_in_seconds||600)*1000;
        setCreated(issued);setSelected(issued.connection_id);setMode("existing");
      }else if(row&&usable(row))await save(row.connection_id,binding?.revision||0,enabled);
      else return;
      if(current(access)){value.refresh();await reloadWithNotice(access,t("画布授权已更新"));}
    }catch(e){
      if(issued){try{await api(`/agent/connections/${issued.connection_id}`,{method:"DELETE"});}catch{/* The list exposes any incomplete key for revocation. */}}
      if(current(access)){setError(agentCanvasError(e));value.refresh();await load(access);}
    }finally{access.busy=false;if(current(access))setBusy(false);}
  }
  async function reissue(){
    const access = activeAccess.current;
    if(!current(access)||access.busy||!access.canEdit||!row||!binding||!canReissue(row))return;
    access.busy=true;loadId.current++;setBusy(true);setError("");setNotice("");
    try{
      const next=await post<CanvasCredential>(`/agent/connections/${row.connection_id}/canvas-pairings`,{canvas_id:canvasId,binding_revision:binding.revision});
      if(current(access)){
        setCreated({...next,expiresAt:Date.now()+(next.pairing_expires_in_seconds||600)*1000});
        await reloadWithNotice(access,t("新配对码已生成。将完整协作指令发给目标设备即可。"));
      }
    }catch(e){if(current(access))setError(agentCanvasError(e));}
    finally{access.busy=false;if(current(access))setBusy(false);}
  }
  async function revokeTrusted(){
    const access = activeAccess.current;
    if(!current(access)||access.busy||!access.canEdit||!row?.canvas_binding?.trusted_device)return;
    access.busy=true;setBusy(true);setError("");
    try{
      await api(`/agent/connections/${row.connection_id}`,{method:"DELETE"});
      if(current(access)){setCreated(null);setSelected("");value.refresh();await reloadWithNotice(access,t("长期配对已撤销"));}
    }catch(e){if(current(access))setError(agentCanvasError(e));}
    finally{access.busy=false;if(current(access))setBusy(false);}
  }
  async function saveName(){
    const access = activeAccess.current;
    if(!current(access)||access.busy||!access.canEdit||!row||!rename?.trim())return;
    access.busy=true;setBusy(true);setError("");
    try{await api(`/agent/connections/${row.connection_id}/name`,{method:"PUT",body:JSON.stringify({name:rename.trim()})});
      if(current(access)){setRename(null);value.refresh();await reloadWithNotice(access,t("名称已更新"));}}
    catch(e){if(current(access))setError(agentCanvasError(e));}
    finally{access.busy=false;if(current(access))setBusy(false);}
  }
  const instruction=agentConnectInstructions(apiServerIdentity,canvasId,canvasTitle,{...secret,connection_id:selected,display_no:row?.display_no||live?.display_no||secret?.display_no,name:row?.name||live?.name||secret?.name});
  const codeExpired=Boolean(secret?.expiresAt&&secret.expiresAt<Date.now());
  async function copy(text:string){
    const access = activeAccess.current;
    try{await navigator.clipboard.writeText(text);if(current(access))setNotice(t("已复制"));}
    catch{if(current(access))setError(t("未能复制，请选中文本手动复制。"));}
  }
  return <div className="canvas-agent-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
    <div ref={dialog} className="canvas-agent-dialog" role="dialog" aria-modal="true" aria-label={t("画布 Agent 连接")} tabIndex={-1} onKeyDown={e=>{
      if(e.key==="Escape"){e.stopPropagation();if(!busy)onClose();}
      if(e.key==="Tab"){const items=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea,a[href]'));const first=items[0],last=items[items.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
    }}>
      <header><div><h2>{t("画布 Agent 连接")}</h2><p>{canvasTitle}</p></div><button type="button" className="icon-button" disabled={busy} aria-label={t("关闭 Agent 连接")} onClick={onClose}><X size={19}/></button></header>
      <p>{t("连接仅授权当前画布。淡色圆圈表示授权有效，不代表 Agent 正在运行。")} <a href={`${apiServerIdentity}/agent/quickstart.md`} target="_blank" rel="noreferrer">{t("快速接入协议")}</a></p>
      {canEdit&&!foreign&&<div className="canvas-agent-tabs"><button type="button" aria-pressed={mode==="existing"} disabled={busy} onClick={()=>setMode("existing")}>{t("已有连接")}</button><button type="button" aria-pressed={mode==="new"} disabled={busy} onClick={()=>{setCreated(null);setSelected("");setMode("new");}}>{t("新建连接")}</button></div>}
      <>
      {canEdit&&!foreign&&<>
        {mode==="existing"?<label>{t("选择 Agent")}<select aria-label={t("选择 Agent")} value={selected} disabled={busy||loading} onChange={e=>{setSelected(e.target.value);setError("");setNotice("");}}><option value="">{loading?t("正在加载"):t("选择已有 API 密钥或智能体")}</option>{connections.filter(item=>(usable(item)&&(!item.canvas_binding?.trusted_device||item.canvas_binding.canvas_id===canvasId))||canReissue(item)||item.connection_id===selected).map(item=><option key={item.connection_id} value={item.connection_id}>{agentLabel(item)}{!usable(item)?` · ${t(!item.claimed_at&&!item.revoked_at?"等待配对":"已失效")}`:""}</option>)}</select></label>:<div className="canvas-agent-fields">
          <label>{t("配对方式")}<select aria-label={t("配对方式")} value={newKind} disabled={busy} onChange={e=>setNewKind(e.target.value as typeof newKind)}>
            <option value="pairing">{t("临时配对码（10 分钟）")}</option>
            <option value="key">{t("临时 API 密钥")}</option>
            <option value="trusted">{t("长期配对（可信设备）")}</option>
          </select></label>
          <label>{t("连接名称")}<input aria-label={t("连接名称")} maxLength={120} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>{newKind==="trusted"?<p>{t("仅在自己的可信设备上使用。设备可重复连接此画布，直至你撤销密钥。")}</p>:<label>{t("授权有效期")}<select aria-label={t("授权有效期")} value={days} disabled={busy} onChange={e=>setDays(Number(e.target.value))}>{[1,7,30,90].map(n=><option key={n} value={n}>{t("{0} 天",n)}</option>)}</select></label>}</div>}
        {mode==="existing"&&binding?.canvas_id&&binding.canvas_id!==canvasId&&<p role="status">{t("此连接当前属于“{0}”，保存后将转接到当前画布。",binding.title||t("其他画布"))}</p>}
        <label>{t("画布权限")}<select aria-label={t("画布权限")} value={permission} disabled={busy} onChange={e=>setPermission(e.target.value as "read"|"write")}><option value="read">{t("只读画布")}</option><option value="write">{t("读取与编辑画布、写入协作轨迹")}</option></select></label>
        <div className="canvas-agent-actions"><button type="button" className="primary-button inline" disabled={busy||loading||(mode==="new"?!name.trim()||!!created:!row||!usable(row))} onClick={()=>void act(mode==="new")}>{busy?t("处理中…"):mode==="new"?t("创建并连接"):t("保存画布授权")}</button>{mode==="existing"&&binding?.canvas_id===canvasId&&binding.enabled&&<button type="button" disabled={busy||!row||!usable(row)} onClick={()=>void act(false,false)}>{t("断开画布")}</button>}{binding?.trusted_device&&!row?.revoked_at&&<button type="button" disabled={busy} onClick={()=>void revokeTrusted()}>{t("撤销长期配对")}</button>}<button type="button" disabled={busy} onClick={()=>{setError("");void load();}}>{t("刷新")}</button></div>
      </>}
      {mode==="existing"&&canEdit&&!foreign&&row&&canReissue(row)&&<div className="canvas-agent-reissue"><button type="button" disabled={busy} onClick={()=>void reissue()}>{t("为此 Agent 重新生成配对码")}</button><small>{t("保留名称、短号和卡片。新设备完成激活后，原密钥失效。")}</small></div>}
      {(foreign||!canEdit)&&<p>{foreign&&agentLabel(foreign)} · {foreign?.permission==="write"?t("读取与编辑画布、写入协作轨迹"):t("只读画布")} · {t("请由连接所有者调整授权。")}</p>}
      {selected&&(row||live||secret)&&<div className="canvas-agent-identity"><strong>{agentLabel(row||live||{...secret!,name:secret?.name||name})}</strong> {canEdit&&row&&usable(row)&&<>{rename===null?<button type="button" onClick={()=>setRename(row.name)}>{t("修改 Agent 名称")}</button>:<label>{t("Agent 新名称")}<input maxLength={120} value={rename} onChange={e=>setRename(e.target.value)} autoFocus/><button type="button" disabled={busy||!rename.trim()} onClick={()=>void saveName()}>{t("保存名称")}</button><button type="button" disabled={busy} onClick={()=>setRename(null)}>{t("取消")}</button></label>}</>}<details><summary>{t("完整 Agent ID")}</summary><code>{selected}</code> <button type="button" onClick={()=>void copy(selected)}>{t("复制 ID")}</button></details></div>}
      {mode==="existing"&&live?.can_manage&&live.enabled&&live.usable&&<AgentListenerSettings key={`${selected}:${live.revision}`} canvasId={canvasId} connectionId={selected} binding={live} onSaved={value.refresh}/>}
      {live?.enabled&&live.usable&&<p role="status">{live.handshake_at||live.receiver_online?t("{0} 已握手，画布连接成功。",agentLabel(live)):t("凭据已签发，等待目标设备握手。")}{(live.listener_state||live.receiver_online)&&" "+listeningStatus(live)}</p>}
      {secret&&<section className="canvas-agent-secret">
        {secret.pairing_code ? <>
          <strong>{t("配对码在 10 分钟内有效。请保留开头的 0，激活后即失效。")}</strong>
          <code className="canvas-pair-code">{secret.pairing_code}</code>
          <small>{t("累计输错 5 次后，配对码失效。")}</small>
        </> : <strong>{secret.trusted_device?t("可信设备密钥只显示一次，保存后可用于下次连接。"):t("密钥仅显示这一次；请勿公开，使用后可断开或撤销。")}</strong>}
      </section>}
      {(secret||canResume)&&<label>{t("协作指令")}<textarea readOnly aria-label={t("协作指令")} value={instruction} onFocus={e=>e.currentTarget.select()}/><button type="button" disabled={codeExpired} onClick={()=>void copy(instruction)}>{secret?.trusted_device?t("复制全部（含可信设备密钥）"):secret?.token?t("复制全部（含临时密钥）"):secret?.pairing_code?t("复制全部（含配对码）"):t("复制同设备接续指令")}</button>{codeExpired&&<small role="status">{t("配对码已过期，可为此 Agent 重新生成。")}</small>}</label>}
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
      </>
    </div>
  </div>;
}

