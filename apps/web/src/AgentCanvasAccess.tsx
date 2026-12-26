import { useEffect, useRef, useState } from "react";
import { Copy, Link2, Unplug } from "lucide-react";
import { api, apiServerIdentity, session } from "./api";
import "./agentCanvas.css";
import { agentConnectInstructions } from "./agentConnectInstructions";
import { CanvasChoiceGrid } from "./CanvasChoiceGrid";
import type {ListenerPolicy} from "@co-growth/contracts/graph";
import {agentLabel} from "./canvasAgentIdentity";
import { t } from "./i18n";

export type AgentCanvasBinding = { display_no?:number; name?:string; listener_state?:"listening"|"suggested"|"paused"|null; listener_policy?:ListenerPolicy; canvas_id: string|null; title?: string; permission:"read"|"write"; enabled:boolean; revision:number; last_activity_at?:string|null; handshake_at?:string|null; trusted_device?:boolean };
export function agentCanvasError(error:unknown) {
  const message=error instanceof Error?error.message:String(error);
  return ({trusted_device_canvas_mismatch:t("可信设备密钥仅适用于原画布。"),agent_connection_unavailable:"连接已过期或撤销，请重新授权。",agent_canvas_binding_conflict:"授权已在其他页面更新，请刷新后重试。",canvas_not_found:"画布不存在或你已无编辑权限。",agent_canvas_scope_denied:"此连接仅能使用获准的画布协作接口。"} as Record<string,string>)[message]||message;
}
export function AgentCanvasAccess({connectionId,binding,disabled,onSaved}:{connectionId:string;binding?:AgentCanvasBinding|null;disabled:boolean;onSaved:()=>void}) {
  const [open,setOpen]=useState(false),[canvases,setCanvases]=useState<Array<{id:string;title:string;workspace_name:string}>>([]);
  const [canvas,setCanvas]=useState(binding?.canvas_id||""),[permission,setPermission]=useState<"read"|"write">(binding?.permission||"write"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [showInstruction,setShowInstruction]=useState(false);
  const instruction=binding?.enabled&&binding.canvas_id&&!disabled
    ? agentConnectInstructions(apiServerIdentity,binding.canvas_id,binding.title||"无标题",{connection_id:connectionId,display_no:binding.display_no,name:binding.name})
    : "";
  const token=useRef(session.token).current,alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const current=()=>alive.current&&session.token===token;
  useEffect(()=>{setCanvas(binding?.canvas_id||"");setPermission(binding?.permission||"write");setShowInstruction(false);},[connectionId,binding?.canvas_id,binding?.permission,binding?.revision]);
  useEffect(()=>{
    if(!open)return;const controller=new AbortController();
    api<{canvases:Array<{id:string;title:string;workspace_name:string}>}>("/agent/canvas-options",{signal:controller.signal}).then(data=>{if(current()&&!controller.signal.aborted)setCanvases(data.canvases);}).catch(e=>{if(current()&&!controller.signal.aborted)setError(agentCanvasError(e));});
    return()=>controller.abort();
  },[open]);
  async function save(enabled:boolean,keepTarget=false){
    if(disabled||busy||!current())return;setBusy(true);setError("");
    try{
      await api(`/agent/connections/${connectionId}/canvas`,{method:"PUT",body:JSON.stringify({canvas_id:keepTarget?binding?.canvas_id:canvas,permission:keepTarget?binding?.permission:permission,enabled,expected_revision:binding?.revision||0})});
      if(current()){setOpen(false);onSaved();}
    }catch(e){if(current()){setError(agentCanvasError(e));onSaved();}}finally{if(current())setBusy(false);}
  }
  async function copyInstruction(){
    setShowInstruction(true);
    try{await navigator.clipboard.writeText(instruction);}catch{setError("未能复制，请选中下方协作指令手动复制。");}
  }
  return <div className="agent-canvas-access">
    <div className="agent-canvas-access-actions"><button className="text-button" disabled={disabled||busy} onClick={()=>setOpen(v=>!v)}><Link2 size={14}/>画布-协作{binding?` · ${binding.title||"画布已删除"}`:""}</button>
      {binding?.canvas_id&&<button className="text-button" disabled={disabled||busy} onClick={()=>void save(!binding.enabled,true)}>{binding.enabled?<Unplug size={14}/>:<Link2 size={14}/>} {binding.enabled?"断开画布":"重连画布"}</button>}
      {binding?.canvas_id&&binding.enabled&&<button className="text-button" disabled={disabled} onClick={()=>void copyInstruction()}><Copy size={14}/>{t("复制同设备接续指令")}</button>}
    </div>
    {binding&&<small>{binding.enabled?(binding.handshake_at?t("已握手"):t("等待 Agent 握手")):t("已断开")} · {binding.permission==="write"?"读取与编辑画布、写入协作轨迹":"只读画布"}</small>}
    {open&&<div className="agent-canvas-access-form">
      <p>此连接将专用于所选画布，不再访问个人库或其他画布。断开后保留已有轨迹。</p>
      <div className="agent-canvas-target"><strong>{t("授权画布")}</strong>
        <CanvasChoiceGrid label={t("授权画布")} choices={canvases.filter(item => !binding?.trusted_device || item.id===binding.canvas_id).map(item => ({ ...item, detail: item.workspace_name }))}
          value={canvas} disabled={disabled || busy} onChange={setCanvas}/>
      </div>
      <label>画布权限<select aria-label="画布权限" value={permission} disabled={busy} onChange={e=>setPermission(e.target.value as "read"|"write")}><option value="write">读取与编辑画布、写入协作轨迹</option><option value="read">只读画布</option></select></label>
      <button className="primary-button inline" disabled={disabled||busy||!canvas} onClick={()=>void save(true)}>{busy?"保存中…":"保存画布授权"}</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
    {showInstruction&&instruction&&<label className="agent-canvas-instruction">协作指令<textarea readOnly value={instruction} onFocus={event=>event.currentTarget.select()}/></label>}
  </div>;
}

type CanvasAgent = AgentCanvasBinding & {connection_id:string;name:string;usable:boolean;can_manage:boolean;receiver_online?:boolean};
export function useCanvasAgents(canvasId:string,enabled:boolean){
  const [state,setState]=useState<{canvas:string;rows:CanvasAgent[];error:string}>({canvas:canvasId,rows:[],error:""});
  const [busy,setBusy]=useState(""),[revision,refresh]=useState(0);
  const live=useRef({canvasId,token:session.token});live.current={canvasId,token:session.token};const token=session.token;
  useEffect(()=>setBusy(""),[canvasId,token]);
  useEffect(()=>{
    if(!enabled||!token)return;const controller=new AbortController();let pending=false,unavailable=false;
    const current=()=>!controller.signal.aborted&&session.token===token;
    const load=async()=>{
      if(pending||unavailable||document.hidden)return;pending=true;
      try {
        const data = await api<{connections:CanvasAgent[]}>(`/canvases/${encodeURIComponent(canvasId)}/agent-connections`, { signal: controller.signal });
        const rows = data.connections || [];
        if (current()) setState(previous => previous.canvas === canvasId && !previous.error && JSON.stringify(previous.rows) === JSON.stringify(rows)
          ? previous : { canvas: canvasId, rows, error: "" });
      }
      catch(e){
        if(current()){
          unavailable=[401,403,404].includes(Number((e as {status?:number}).status));
          setState(previous=>({canvas:canvasId,rows:!unavailable&&previous.canvas===canvasId?previous.rows:[],error:agentCanvasError(e)}));
        }
      }finally{pending=false;}
    };
    void load();const timer=window.setInterval(()=>void load(),5000);window.addEventListener("focus",load);
    return()=>{controller.abort();clearInterval(timer);window.removeEventListener("focus",load);};
  },[canvasId,token,enabled,revision]);
  const rows=enabled&&state.canvas===canvasId?state.rows:[];
  async function toggle(row:CanvasAgent){
    if(!row.can_manage||!row.usable||busy)return;setBusy(row.connection_id);
    try{
      await api(`/agent/connections/${row.connection_id}/canvas`,{method:"PUT",body:JSON.stringify({canvas_id:canvasId,permission:row.permission,enabled:!row.enabled,expected_revision:row.revision})});
      if(live.current.canvasId===canvasId&&live.current.token===token){setState(old=>({...old,rows:old.rows.map(item=>item.connection_id===row.connection_id?{...item,enabled:!item.enabled,revision:item.revision+1}:item)}));refresh(v=>v+1);}
    }catch(e){if(live.current.canvasId===canvasId&&live.current.token===token)setState(old=>({...old,error:agentCanvasError(e)}));}
    finally{if(live.current.canvasId===canvasId&&live.current.token===token)setBusy("");}
  }
  return {rows,busy,error:state.canvas===canvasId?state.error:"",toggle,refresh:()=>refresh(v=>v+1)};
}
export function CanvasAgentBadge({value}:{value:ReturnType<typeof useCanvasAgents>}){
  const active=value.rows.filter(row=>row.usable&&row.enabled);
  if(!active.length)return null;
  return <span className={`canvas-agent-badge${active.length?" connected":" disconnected"}`} role="img" aria-label={active.length?"画布已连接 Agent":"画布 Agent 已断开"} title={active.length?`已连接：${active.map(r=>agentLabel(r)).join("、")}；Agent 主动提交轨迹。右键可断开。`:"Agent 已断开或授权失效；右键可重连有效连接。"}>{active.length?<Link2 size={17}/>:<Unplug size={17}/>}</span>;
}
export function CanvasAgentMenu({value,onAction}:{value:ReturnType<typeof useCanvasAgents>;onAction:()=>void}){
  return <>{value.rows.filter(row=>row.can_manage).map(row=><button role="menuitem" key={row.connection_id} disabled={!row.usable||Boolean(value.busy)} onClick={()=>{void value.toggle(row);onAction();}}>{row.enabled?<Unplug size={14}/>:<Link2 size={14}/>} {row.enabled?"断开 Agent":"重连 Agent"} · {agentLabel(row)}{!row.usable?"（需重新授权）":""}</button>)}</>;
}
