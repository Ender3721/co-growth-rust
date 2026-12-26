import {useState} from "react";
import type {ListenerPolicy} from "@co-growth/contracts/graph";
import {api} from "./api";
import {agentCanvasError, type AgentCanvasBinding} from "./AgentCanvasAccess";
import {t} from "./i18n";

export function AgentListenerSettings({connectionId,canvasId,binding,onSaved}:{connectionId:string;canvasId:string;binding:AgentCanvasBinding;onSaved:()=>void}) {
  const [policy,setPolicy]=useState<ListenerPolicy>(binding.listener_policy??{mode:"prompt",context_percent:80,output_chars:32000});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function save(pause:boolean) {
    if(busy)return;
    setBusy(true);setMessage("");
    try {
      await api(`/agent/connections/${connectionId}/listener`,{method:"PUT",body:JSON.stringify({canvas_id:canvasId,binding_revision:binding.revision,...(pause?{pause:true}:{policy})})});
      onSaved();setMessage(t(pause?"监听已暂停，可在新会话中接续。":"监听设置已保存"));
    } catch(error) {setMessage(agentCanvasError(error));}
    finally {setBusy(false);}
  }
  return <details className="canvas-agent-listener"><summary>{t("监听与换会话")}</summary>
    <label>{t("达到上限时")}<select value={policy.mode} onChange={e=>setPolicy({...policy,mode:e.target.value as ListenerPolicy["mode"]})}>
      <option value="prompt">{t("提醒我换会话")}</option><option value="pause">{t("自动暂停监听")}</option><option value="off">{t("继续监听")}</option>
    </select></label>
    {policy.mode!=="off"&&<><label>{t("宿主报告的上下文占用（%）")}<input type="number" min={1} max={100} value={policy.context_percent} onChange={e=>setPolicy({...policy,context_percent:Number(e.target.value)})}/></label>
    <label>{t("监听输出上限（字符）")}<input type="number" min={1000} max={1000000} value={policy.output_chars} onChange={e=>setPolicy({...policy,output_chars:Number(e.target.value)})}/></label></>}
    <div className="canvas-agent-actions"><button type="button" disabled={busy||policy.context_percent<1||policy.context_percent>100||policy.output_chars<1000||policy.output_chars>1000000} onClick={()=>void save(false)}>{t("保存监听设置")}</button>
    <button type="button" disabled={busy||binding.listener_state==="paused"} onClick={()=>void save(true)}>{t("立即暂停监听")}</button></div>
    {message&&<small role="status">{message}</small>}
  </details>;
}
