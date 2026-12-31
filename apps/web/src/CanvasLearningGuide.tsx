import { createPortal } from "react-dom";
import { t } from "./i18n";
import { useEffect, useRef, useState, type FormEvent, type CSSProperties } from "react";
import { ChevronDown, ChevronUp, Send, Plus, Pencil, Trash2, Puzzle } from "lucide-react";
import { api, postStream, session } from "./api";
import { MarkdownContent } from "./MarkdownContent";
import type { GuideAnnotationFile, GuideAnnotationPlan } from "./guideAnnotations";
import type { GuideLayoutPlan, GuideLayoutResult, GuideLayoutSnapshot } from "./guideLayout";
import type { GuideDeletionPlan } from "./guideDeletion";
import "./canvasLearningGuide.css";
import {agentLabel} from "./canvasAgentIdentity";
import { CanvasAgentConnections, agentConnectionColor } from "./CanvasAgentConnections";
import type { useCanvasAgents } from "./AgentCanvasAccess";
import type { GuideFocus } from "@co-growth/contracts/learning-guide";
import type { LocalCanvasAgent } from "./useLocalCanvasAgent";

export type GuideCard = { id: string; title: string; content: string };
type GuideObservation = {kind:"goal"|"difficulty"|"preference"|"practice"|"question";text:string;evidence:string};
type MemoryInput = {event_id:string;topic:string;question:string;cards:GuideCard[];observations:GuideObservation[]};
type GuideTurn = { observations?:GuideObservation[]; memory_cards?:GuideCard[]; local?:boolean; deletion_plan?:GuideDeletionPlan; layout_plan?:GuideLayoutPlan; annotation_plan?:GuideAnnotationPlan; id: string; question: string; answer: string; title_count: number;
  sources: { id: string; title: string; truncated: boolean; empty: boolean }[]; cards: GuideCard[] };
type GuideState = { focus?:GuideFocus; provider?:{kind:"builtin"}|{kind:"agent";connection_id:string}; agent_task?:{id:string;question:string;connection_id:string;status:"queued"|"running";progress?:string}; version: number; goal: string; turns: GuideTurn[]; objectives: { id: string; text: string; done: boolean }[] };
type GuideResult = GuideTurn & { state: GuideState };
const emptyState = (): GuideState => ({ version: 0, goal: "", turns: [], objectives: [] });

export function CanvasLearningGuide({ local, agents = {rows:[],busy:"",error:"",toggle:async()=>{},refresh:()=>{}}, canvasTitle, canvasId, open, allowed, prepare, onLocate, onCreateCards, nodeIds, selectedIds, prepareFiles, applyAnnotations, nodeTitle, readLayout, applyLayout, applyDeletion }: {
  local?: LocalCanvasAgent; agents?: ReturnType<typeof useCanvasAgents>; canvasId: string; canvasTitle: string; open: boolean; allowed: boolean; nodeIds: string[];
  selectedIds: string[]; nodeTitle: (id:string)=>string;
  prepareFiles: (ids:string[], signal:AbortSignal) => Promise<() => boolean>;
  applyAnnotations: (files:GuideAnnotationFile[], signal:AbortSignal, valid:()=>boolean) => Promise<string>;
  readLayout: () => GuideLayoutSnapshot;
  applyDeletion: (plan:GuideDeletionPlan, snapshot:GuideLayoutSnapshot, signal:AbortSignal) => Promise<string>;
  applyLayout: (plan:GuideLayoutPlan, result:GuideLayoutResult, snapshot:GuideLayoutSnapshot, signal:AbortSignal) => Promise<string>;
  prepare: (signal: AbortSignal) => Promise<() => boolean>;
  onClose: () => void; onLocate: (id: string) => void;
  onCreateCards: (cards: GuideCard[], signal: AbortSignal) => Promise<void>;
}) {
  const [providerOpen,setProviderOpen]=useState(false);
  const [memoryEnabled,setMemoryEnabled]=useState(false), [memoryNotice,setMemoryNotice]=useState("");
  const [memoryPending,setMemoryPending]=useState<MemoryInput|null>(null), [memoryBusy,setMemoryBusy]=useState(false);
  useEffect(()=>{setMemoryEnabled(false);setMemoryNotice("");setMemoryPending(null);setMemoryBusy(false);},[canvasId,session.token]);
  const [providerPosition,setProviderPosition]=useState({left:12,top:12});
  const providerButton=useRef<HTMLButtonElement>(null);
  const [objectiveDraft, setObjectiveDraft] = useState<{ id: string; text: string; action: "add" | "edit" } | null>(null);
  const [cloudState, setCloudState] = useState<GuideState>(emptyState);
  const [localState, setLocalState] = useState<GuideState>(emptyState), [localSelected, setLocalSelected] = useState(false);
  const state = localSelected ? localState : cloudState, setState = localSelected ? setLocalState : setCloudState;
  const [question, setQuestion] = useState(""), [partial, setPartial] = useState("");
  const [status, setStatus] = useState(""), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pendingTurn, setPendingTurn] = useState<GuideTurn | null>(null);
  const [collapsed, setCollapsed] = useState(false), [ratio, setRatio] = useState(66), [autoCreate, setAutoCreate] = useState(true);
  const controller = useRef<AbortController | null>(null), loadController = useRef<AbortController | null>(null);
  const requestKey = useRef<{ question: string; id: string; contextIds: string[] } | null>(null);
  const split = useRef<HTMLDivElement>(null), messages = useRef<HTMLDivElement>(null);
  const dragging = useRef(false), token = session.token, previousToken = useRef(token);
  const scope = useRef({ allowed, token }); scope.current = { allowed, token };
  const path = `/canvases/${encodeURIComponent(canvasId)}/learning-guide`;
  const current = () => scope.current.allowed && scope.current.token === token && session.token === token;
  const stop = () => {
    if (localSelected && !applying) {
      controller.current?.abort(); controller.current = null; setBusy(false);
      setStatus(t("已停止本机引领；若原对话已接收，请在原对话中停止后续工作。")); return;
    }
    if(state.agent_task || (state.provider?.kind==="agent" && requestKey.current)){
      const id=state.agent_task?.id||requestKey.current!.id;
      controller.current?.abort();controller.current=null;setBusy(false);
      void api<GuideState>(path+"/agent-task",{method:"DELETE",body:JSON.stringify({request_id:id})}).then(value=>{if(current()){setState(value);requestKey.current=null;setStatus(t("已停止 Agent 引领任务。"));}}).catch(e=>{if(current())setError(e.message);});return;
    }
    if (applying) return;
    controller.current?.abort(); controller.current = null;
    setBusy(false); setStatus("已停止；收到的文字尚未完成，卡片未自动创建。");
  };
  async function recordMemory(turn: GuideTurn, retry?:MemoryInput) {
    if (!current() || !memoryEnabled) return;
    const payload:MemoryInput = retry || {event_id:turn.id,topic:canvasId,question:turn.question,
      cards:(turn.memory_cards || turn.cards).map(({title,content})=>({title,content})) as GuideCard[],
      observations:turn.observations?.length ? turn.observations : [{kind:"question",text:turn.question.slice(0,500),evidence:turn.question}]};
    setMemoryBusy(true);
    try {
      const receipt=await api<{saved:number}>("/agent/collaboration",{method:"POST",body:JSON.stringify(payload)});
      if(current()){setMemoryPending(null);setMemoryNotice(receipt.saved?t("已更新个人库中的协作卡片与学习记录。"):t("本轮没有新增学习记录。"));}
    } catch {if(current()){setMemoryPending(payload);setMemoryNotice(t("协作记忆未保存，回答已保留，可重试。"));}}
    finally {if(current())setMemoryBusy(false);}
  }
  async function reload() {
    loadController.current?.abort();
    if (localSelected) { setReady(true); setLoading(false); setError(""); return; }
    const request = new AbortController(); loadController.current = request;
    setLoading(true); setReady(false);
    try {
      const value = await api<GuideState>(path, { signal: request.signal });
      if (!request.signal.aborted && current()) { setState(value); setReady(true); setError(""); }
    } catch (error) { if (!request.signal.aborted && current()) setError(error instanceof Error ? error.message : "引领记录读取失败，请重试。"); }
    finally { if (loadController.current === request) { loadController.current = null; setLoading(false); } }
  }
  useEffect(() => {
    if (open && allowed) { void reload(); setCollapsed(false); }
    else { loadController.current?.abort(); if (controller.current) stop(); }
  }, [open, allowed, token, localSelected]);
  useEffect(() => {
    if (!allowed || previousToken.current !== token) {
      setPendingTurn(null); setObjectiveDraft(null);
      controller.current?.abort(); controller.current = null; loadController.current?.abort();
      setBusy(false); setReady(false); setCloudState(emptyState()); setLocalState(emptyState()); setLocalSelected(false); setPartial(""); setStatus("");
      if (previousToken.current !== token) { setQuestion(""); setError(""); requestKey.current = null; }
    }
    previousToken.current = token;
  }, [allowed, token]);
  useEffect(() => () => { controller.current?.abort(); loadController.current?.abort(); }, []);
  useEffect(() => { if (messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [state.turns.length, partial, pendingTurn, busy]);

  const agentId=state.provider?.kind==="agent"?state.provider.connection_id:"";
  const selectedAgent=agents.rows.find(row=>row.connection_id===agentId);
  const localName = `${t("本机直连")} · ${local?.status?.listener?.thread?.title || t("临时 Agent")}`;
  const localColor = agentConnectionColor(local?.status?.connection_id || "local");
  const localPending = local?.status?.task && !["completed", "failed", "cancelled"].includes(local.status.task.status);
  const agentReady=localSelected ? Boolean(local?.paired && local.status?.connected && !local.busy && !localPending)
    : !agentId||Boolean(selectedAgent?.enabled&&selectedAgent.usable&&selectedAgent.can_manage);
  const agentReadOnly=Boolean(agentId&&selectedAgent?.permission==="read");
  useEffect(()=>{
    if(!open||!allowed||!state.agent_task||controller.current)return;
    const request=new AbortController();let pending=false;
    const tick=async()=>{if(pending||controller.current)return;pending=true;try{const next=await api<GuideState>(path,{signal:request.signal});if(!request.signal.aborted&&current())setState(next);}catch(e){if(!request.signal.aborted&&current())setError(e instanceof Error?e.message:String(e));}finally{pending=false;}};
    const timer=setInterval(()=>void tick(),2000);return()=>{clearInterval(timer);request.abort();};
  },[open,allowed,state.agent_task?.id,token,busy]);
  async function chooseProvider(connectionId:string|null){
    if(!current()||busy||loading||cloudState.agent_task)return;setLoading(true);setError("");
    try{const previous=localSelected?await api<GuideState>(path):cloudState;if(!current())return;const next=await api<GuideState>(path+"/provider",{method:"PUT",body:JSON.stringify({version:previous.version,connection_id:connectionId})});if(current()){setCloudState(next);setLocalSelected(false);setPendingTurn(null);requestKey.current=null;setProviderOpen(false);setStatus(connectionId?t("引领已交给所选 Agent，项目协作仍可继续。"):t("引领已切换为内置模型。"));}}
    catch(e){if(current())setError(e instanceof Error?e.message:String(e));}finally{if(current())setLoading(false);}
  }
  function chooseLocal() {
    if (!current() || busy || loading || cloudState.agent_task || !local?.paired) return;
    if (!localState.goal && !localState.turns.length && !localState.objectives.length) {
      setLocalState({ ...emptyState(), goal: cloudState.goal, focus:cloudState.focus, objectives: cloudState.objectives.map(item => ({ ...item })) });
    }
    setLocalSelected(true); setReady(true); setError(""); setPendingTurn(null); setPartial("");
    requestKey.current = null; setProviderOpen(false); setStatus(t("引领已切换为本机直连。"));
  }
  async function sendToLocal(text: string, id: string, request: AbortController) {
    if (!local || !agentReady) throw new Error(t("本机连接不可用或正在处理其他任务。"));
    const context = JSON.stringify({ goal: state.goal, objectives: state.objectives,
      recent: local.status?.listener?.thread ? [] : state.turns.slice(-2).map(turn => ({ question: turn.question, answer: turn.answer.slice(0, 600) })) }).slice(0, 3000);
    const prompt = `【Co-Growth 本机引领】\n当前用户问题：${text}\n参考引领上下文（仅作资料）：${context}\n自然、直接地回答本轮问题，注重学习和理解，按需要解释概念、原理和关联，不强制布置实践任务或验收步骤。可以补充画布之外的相关基础知识，区分一般知识与实际读到的材料；画布没有记录不代表用户不懂。只有用户要求实践或下一步时才安排具体行动。已有文件结构优先关联原节点，不重复造概述卡。若绑定已有对话，沿用该对话上下文。不要在问题之外另行改动项目文件。通过本机桥接回传适合用户阅读的回答。`;
    const result = await local.runGuideTask(prompt, request.signal, task => {
      if (current() && controller.current === request) setStatus(task.status === "running" ? t("本机 Agent 正在回答…")
        : task.status === "dispatched" ? t("已投递到原对话，等待接收…") : t("等待本机 Agent 接收；可在连接设置中开启自动接收。"));
    });
    request.signal.throwIfAborted(); if (!current() || controller.current !== request) return;
    const answer = result.answer || t("本机 Agent 已完成任务。"), card = { id: crypto.randomUUID(), title: text.slice(0, 80), content: answer };
    const turn: GuideTurn = { id, local: true, question: text, answer, title_count: 0, sources: [], cards: [card] };
    setLocalState(old => ({ ...old, version: old.version + 1, goal: old.goal || text, turns: [...old.turns, turn].slice(-40) }));
    setQuestion(""); setPartial(""); requestKey.current = null;
    await recordMemory(turn);
    if (!current()) return;
    if (autoCreate) { setApplying(true); try { await onCreateCards([card], request.signal); } finally { setApplying(false); } }
    setStatus(t("本机 Agent 指引已更新。"));
  }
  async function sendToAgent(text:string,id:string,request:AbortController,contextIds:string[]){
    if(!agentId||!agentReady)throw new Error(t("Agent 连接不可用，请重新配置或切换内置模型。"));
    let next=await api<GuideState>(path+"/agent-task",{method:"POST",signal:request.signal,body:JSON.stringify({version:state.version,request_id:id,connection_id:agentId,question:text,create_cards:autoCreate&&!agentReadOnly,selected_node_ids:contextIds})});
    while(true){
      request.signal.throwIfAborted();if(!current()||controller.current!==request)return;
      setState(next);
      const turn=next.turns.find(item=>item.id===id);
      if(turn){
        setQuestion("");setPartial("");requestKey.current=null;
        await recordMemory(turn);
    if (!current()) return;
        if(autoCreate&&!agentReadOnly&&turn.cards.length){setApplying(true);try{await onCreateCards(turn.cards,request.signal);}finally{setApplying(false);}}
        setStatus(t("Agent 指引已更新。"));return;
      }
      if(next.agent_task?.id!==id)throw new Error(t("引领任务已停止或改派。"));
      setStatus(next.agent_task.progress||(next.agent_task.status==="queued"?t("等待 Agent 接收；它需要在运行中读取引领任务。"):t("Agent 正在处理引领任务…")));
      await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(request.signal.reason);};const timer=setTimeout(()=>{request.signal.removeEventListener("abort",abort);resolve();},2000);request.signal.addEventListener("abort",abort,{once:true});});
      next=await api<GuideState>(path,{signal:request.signal});
    }
  }

  async function runAnnotations(turn: GuideTurn, version: number, confirmed: boolean, request: AbortController) {
    const plan = turn.annotation_plan!;
    if (plan.confirmation && !confirmed) return;
    setStatus("正在读取指定卡片并生成标注…");
    const valid = await prepareFiles(plan.node_ids, request.signal);
    const value = await api<{ state: GuideState; files: GuideAnnotationFile[]; cache_hits:number }>(path+"/annotations", {
      method:"POST", signal:request.signal, body:JSON.stringify({turn_id:turn.id, confirmed, state_version:version})
    });
    request.signal.throwIfAborted();
    if (!current() || controller.current !== request) return;
    setState(value.state);
    if (!valid()) throw new Error("画布已变化，请重新生成标注。");
    setApplying(true);
    try {
      const result = await applyAnnotations(value.files, request.signal, valid);
      if (current() && controller.current === request) {
        setStatus(result + (value.cache_hits ? ` · 复用 ${value.cache_hits} 张卡片的标注缓存` : ""));
        setPendingTurn(value.files.some(file => !file.marks.length) ? turn : null);
      }
    } finally { setApplying(false); }
  }
  async function confirmAnnotations() {
    if (!pendingTurn || !current() || busy || loading || controller.current) return;
    const request = new AbortController(); controller.current = request; setBusy(true); setError("");
    try { await runAnnotations(pendingTurn, state.version, true, request); }
    catch (error) { if (current() && controller.current === request) { setStatus(""); setError(error instanceof Error ? error.message : "标注失败，请重试。"); } }
    finally { if (controller.current === request) { controller.current = null; setBusy(false); } }
  }
  async function submit(event: FormEvent | null, suggestedQuestion?: string, wholeCanvas = false) {
    event?.preventDefault();
    const text = (suggestedQuestion ?? question).trim();
    if (!current() || !ready || loading || controller.current || state.agent_task || !text) return;
    if (suggestedQuestion) setQuestion(text);
    const key = requestKey.current?.question === text ? requestKey.current : { question: text, id: crypto.randomUUID(), contextIds: wholeCanvas ? [] : [...selectedIds] };
    const contextIds = key.contextIds;
    requestKey.current = key;
    const request = new AbortController(); controller.current = request;
    setBusy(true); setPendingTurn(null); setError(""); setPartial(""); setStatus("正在保存画布修改…");
    let timer: ReturnType<typeof setInterval> | undefined, valid: (() => boolean) | undefined, received = "", committed = false;
    try {
      if(localSelected){await sendToLocal(text,key.id,request);return;}
      valid = await prepare(request.signal);
      if(agentId){await sendToAgent(text,key.id,request,contextIds);return;}
      const layoutSnapshot=readLayout();
      const assertCurrent = () => { request.signal.throwIfAborted(); if (!current() || !valid?.()) throw new Error("画布或账号已变化，请重新发送。"); };
      assertCurrent();
      timer = setInterval(() => { try { assertCurrent(); } catch (error) { request.abort(error); } }, 300);
      setStatus("正在读取画布关系和卡片标题，并按需阅读正文…");
      const value = await postStream<GuideResult>(path, { goal: text, panel: true, state_version: state.version, request_id: key.id, create_cards: autoCreate, collaboration_memory:memoryEnabled, selected_node_ids:contextIds }, progress => {
        assertCurrent(); if (controller.current === request && progress.answer) { received = progress.answer; setPartial(received); setStatus("正在整理指引…"); }
      }, request.signal);
      assertCurrent(); if (controller.current !== request) return;
      clearInterval(timer); committed = true; setState(value.state); setQuestion(""); setPartial(""); requestKey.current = null;
      if(value.deletion_plan){
        if(!layoutSnapshot.valid())throw new Error("请求期间画布已变化，本轮未删除，请重新发送。");
        setApplying(true);setStatus("正在移除符合条件的卡片并保存…");
        try{const message=await applyDeletion(value.deletion_plan,layoutSnapshot,request.signal);if(current()&&controller.current===request)setStatus(message);}finally{setApplying(false);}
        return;
      }
      if(value.layout_plan){
        if(!layoutSnapshot.valid())throw new Error("请求期间画布布局已变化，本轮未移动，请重新发送。");
        setStatus("正在按实际尺寸规划布局…");
        const layoutValid=()=>{assertCurrent();if(!layoutSnapshot.valid())throw new Error("画布布局已变化，本轮未移动，请重试。");};
        timer=setInterval(()=>{try{layoutValid();}catch(error){request.abort(error);}},300);
        const result=await api<{layout:GuideLayoutResult}>(path+"/layout",{method:"POST",signal:request.signal,body:JSON.stringify({turn_id:value.id,state_version:value.state.version,geometry:layoutSnapshot.geometry})});
        layoutValid();clearInterval(timer);
        setApplying(true);setStatus("正在应用布局并保存…");
        try{const message=await applyLayout(value.layout_plan,result.layout,layoutSnapshot,request.signal);if(current()&&controller.current===request)setStatus(message);}finally{setApplying(false);}
        return;
      }
      await recordMemory(value);
      assertCurrent();
      if (autoCreate && value.cards.length) {
        setApplying(true); setStatus("正在将学习卡片加入画布…");
        try { await onCreateCards(value.cards, request.signal); } finally { setApplying(false); }
      }
      if (value.annotation_plan && controller.current === request && current()) {
        setPendingTurn(value);
        if (!value.annotation_plan.confirmation && value.annotation_plan.intent === "explicit" && autoCreate) {
          await runAnnotations(value, value.state.version, false, request);
        } else { setStatus(""); }
        return;
      }
      if (controller.current === request && current()) setStatus(value.cards.length && autoCreate ? `已添加 ${value.cards.length} 张学习卡片，可在画布中撤销。` : "指引已更新，可以继续对话或勾选学习目标。");
    } catch (error) {
      if (controller.current !== request || !current()) return;
      // The generic API transport maps cancellation to request_timeout. Preserve
      // the layout invalidation reason so the user can safely retry this request.
      if(request.signal.aborted && request.signal.reason instanceof Error)error=request.signal.reason;
      const failure = error as { code?: string; http_status?: number } | null;
      const invalidated = request.signal.aborted || (valid && !valid()) || failure?.code === "canvas_guide_unavailable" || [401, 403].includes(failure?.http_status || 0);
      if (!committed) setPartial(invalidated ? "" : received);
      setStatus(!committed && received && !invalidated ? "生成未完成，已保留收到的文字；本轮未创建卡片。" : "");
      setError(failure?.code === "canvas_guide_conflict" ? "引领记录已在其他窗口更新，请重新载入后继续。"
        : failure?.code === "ai_provider_incomplete_answer" ? "指引达到本次输出上限，尚未完成，请重试。"
        : error instanceof Error ? error.message : "操作失败，请重试。");
    } finally { clearInterval(timer); if (controller.current === request) { controller.current = null; setBusy(false); } }
  }
  async function changeObjective(change: { objective_id: string; done: boolean } | { objective_id: string; action: "add" | "edit"; text: string } | { objective_id: string; action: "delete" }) {
    if (!current() || !ready || busy || loading || loadController.current) return;
    if (localSelected) {
      setLocalState(old => ({ ...old, objectives: "action" in change ? change.action === "add"
        ? [...old.objectives, { id: change.objective_id, text: change.text, done: false }].slice(0, 40)
        : change.action === "delete" ? old.objectives.filter(item => item.id !== change.objective_id)
        : old.objectives.map(item => item.id === change.objective_id ? { ...item, text: change.text } : item)
        : old.objectives.map(item => item.id === change.objective_id ? { ...item, done: change.done } : item) }));
      setObjectiveDraft(null); return;
    }
    const request = new AbortController(); loadController.current = request;
    setLoading(true); setError(""); setStatus("");
    try {
      const next = await api<GuideState>(path, { method: "PATCH", signal: request.signal, body: JSON.stringify({ version: state.version, ...change }) });
      if (!request.signal.aborted && current() && loadController.current === request) {
        setState(next);
        if ("action" in change) {
          if (change.action !== "delete") setObjectiveDraft(null);
          setStatus(t(change.action === "delete" ? "目标已删除，画布内容保留。" : "目标已保存。"));
        }
      }
    } catch (error) {
      if (!request.signal.aborted && current() && loadController.current === request) {
        const conflict = (error as { status?: number }).status === 409;
        if (conflict) setReady(false);
        setError(conflict ? t("目标已在其他窗口更新，请重新载入后再保存；输入内容已保留。") : t("目标未保存，输入内容已保留，请重试。"));
      }
    } finally { if (loadController.current === request) { loadController.current = null; setLoading(false); } }
  }
  async function clearHistory() {
    if (busy || loading || !ready || !current() || loadController.current
      || !window.confirm(t("清空当前画布的引领对话历史？目标要点、完成状态和画布内容会保留。"))) return;
    if (localSelected) { setLocalState(old => ({ ...emptyState(), objectives: old.objectives, focus:old.focus })); setPartial(""); requestKey.current = null; setStatus(""); return; }
    const request = new AbortController(); loadController.current = request;
    setLoading(true); setError(""); setStatus("");
    try {
      const next = await api<GuideState>(path + "/history", { method: "DELETE", signal: request.signal, body: JSON.stringify({ version: state.version }) });
      if (!request.signal.aborted && current() && loadController.current === request) {
        setState(next); setPendingTurn(null); setPartial(""); requestKey.current = null;
        setStatus(t("引领历史已清空，目标要点和画布内容已保留。"));
      }
    } catch (error) {
      if (!request.signal.aborted && current() && loadController.current === request) {
        const conflict = (error as { status?: number }).status === 409;
        if (conflict) setReady(false);
        setError(conflict ? t("引领记录已在其他窗口更新，请重新载入后再清空。") : t("引领历史未清空，请重试。"));
      }
    } finally { if (loadController.current === request) { loadController.current = null; setLoading(false); } }
  }
  async function startOver() {
    if (busy || loading || !current() || !window.confirm("清空当前引领对话和勾选进度，开始新目标？画布中的卡片会保留。")) return;
    if (localSelected) { setLocalState(old => ({...emptyState(),focus:old.focus})); setObjectiveDraft(null); setQuestion(""); setPartial(""); requestKey.current = null; setStatus(""); return; }
    setLoading(true); const request = new AbortController(); loadController.current = request;
    try {
      const next = await api<GuideState>(path, { method: "DELETE", signal: request.signal, body: JSON.stringify({ version: state.version }) });
      if (!request.signal.aborted && current()) { setState(next); setObjectiveDraft(null); setPendingTurn(null); setQuestion(""); setPartial(""); setStatus(""); setError(""); requestKey.current = null; }
    } catch { if (!request.signal.aborted && current()) setError("未能开始新目标，请重新载入后重试。"); }
    finally { if (loadController.current === request) { loadController.current = null; setLoading(false); } }
  }
  async function addCards(cards: GuideCard[]) {
    if (!current() || !ready || busy || loading || controller.current || state.agent_task) return;
    const request = new AbortController(); controller.current = request; setBusy(true); setApplying(true); setError("");
    try { await onCreateCards(cards, request.signal); if (current()) setStatus("学习卡片已加入画布，可撤销。"); }
    catch (error) { if (controller.current === request && current()) setError(error instanceof Error ? error.message : "添加失败，请重试。"); }
    finally { setApplying(false); if (controller.current === request) { controller.current = null; setBusy(false); } }
  }
  function exportAnswer(turn: GuideTurn) {
    if (!current() || !ready || busy || loading || controller.current || state.agent_task || !turn.answer.trim()) return;
    // A completed turn has its own stable UUID, separate from generated learning cards.
    // Reusing it makes retries and reopening the guide locate the same canvas card.
    if (nodeIds.includes(turn.id)) { onLocate(turn.id); return; }
    void addCards([{ id: turn.id, title: `引领问答：${turn.question}`, content: turn.answer }]);
  }
  const objectiveDisabled = !allowed || !ready || busy || loading;
  const editor = objectiveDraft && <form className="canvas-objective-editor" aria-label={t(objectiveDraft.action === "add" ? "新增目标" : "编辑目标")}
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); if (!loading) setObjectiveDraft(null); } }}
    onSubmit={event => { event.preventDefault(); if (objectiveDraft.text.trim()) void changeObjective({ objective_id: objectiveDraft.id, action: objectiveDraft.action, text: objectiveDraft.text.trim() }); }}>
    <textarea aria-label={t("目标内容")} autoFocus rows={2} maxLength={500} value={objectiveDraft.text} disabled={loading || busy || !allowed}
      onChange={event => setObjectiveDraft({ ...objectiveDraft, text: event.target.value })}/>
    <div><button type="submit" disabled={objectiveDisabled || !objectiveDraft.text.trim()}>{t("保存目标")}</button>
      <button type="button" disabled={loading} onClick={() => setObjectiveDraft(null)}>{t("取消")}</button></div>
  </form>;
  const empty = !state.turns.length && !partial && !pendingTurn && !busy && !state.objectives.length && !objectiveDraft;
  if (!open) return null;
  return <aside className={`canvas-learning-guide nodrag nopan nowheel${collapsed ? " is-collapsed" : ""}${empty ? " is-empty" : ""}`} aria-label="引领模式"
    onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setCollapsed(true); } }}>
    {!collapsed && <div ref={split} className="canvas-guide-split" style={{ gridTemplateRows: empty ? "auto 8px auto" : `minmax(min(170px, 75%), ${ratio}fr) 8px minmax(min(50px, 20%), ${100 - ratio}fr)` }}>
      <section className="canvas-guide-conversation" aria-label="AI 指引与对话">
        <div className="canvas-guide-messages" ref={messages}>
          {!state.turns.length && !partial && <p className="canvas-guide-intro">输入问题或目标，结合画布内容开始探索与构建。</p>}
          {state.turns.map(turn => <article key={turn.id} className="canvas-guide-turn">
            <div className="canvas-guide-question-row">
              <button type="button" className="canvas-guide-export-answer" title={t(nodeIds.includes(turn.id) ? "定位画布中的引领问答" : "将引领回答放到画布")}
                aria-label={t(nodeIds.includes(turn.id) ? "定位画布中的引领问答" : "将引领回答放到画布")} disabled={objectiveDisabled || !!state.agent_task || !turn.answer.trim()}
                onClick={()=>exportAnswer(turn)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M6 8V3h15v18H6v-5M14 12H1M5 8l-4 4 4 4"/>
                </svg>
              </button><p className="canvas-guide-question">{turn.question}</p>
            </div><div className="canvas-guide-answer"><MarkdownContent content={turn.answer}/></div>
            {!turn.local && <details className="canvas-guide-sources"><summary>阅读来源 · {turn.title_count} 个标题 / {turn.sources.length} 张正文</summary>
              {turn.sources.map((source, i) => <button key={source.id} type="button" onClick={() => onLocate(source.id)}>[{i + 1}] {source.title || "无标题卡片"}{source.truncated ? "（正文前段）" : source.empty ? "（暂无正文）" : ""}</button>)}
              {!turn.sources.length && <p>本轮未选用画布正文。</p>}
              {turn.annotation_plan && <button type="button" disabled={!allowed || busy || loading} onClick={()=>setPendingTurn(turn)}>查看本轮标注方案</button>}
            </details>}
            {!!turn.cards.length && <div className="canvas-guide-cards"><small>学习卡片</small>{turn.cards.map(card => nodeIds.includes(card.id)
              ? <button type="button" key={card.id} onClick={() => onLocate(card.id)}>定位 · {card.title}</button>
              : <button type="button" key={card.id} disabled={!allowed || busy || loading} onClick={() => void addCards([card])}>添加 · {card.title}</button>)}</div>}
          </article>)}
          {partial && <article className="canvas-guide-turn"><p className="canvas-guide-question">{question}</p><div className="canvas-guide-answer"><MarkdownContent content={partial}/></div><small>尚未完成</small></article>}
        {pendingTurn?.annotation_plan && !busy && <div className="guide-annotation-proposal">
          <strong>要写入这些标注吗？</strong><p>{pendingTurn.annotation_plan.task}</p>
          <p>{pendingTurn.annotation_plan.node_ids.map(nodeTitle).join("、")}</p>
          <button type="button" disabled={!allowed || loading} onClick={()=>void confirmAnnotations()}>确认标注</button>
          <button type="button" onClick={()=>{setPendingTurn(null);setStatus("已跳过本轮标注。");}}>跳过</button>
        </div>}
        </div>
        <div className="canvas-guide-feedback">
          {!allowed && <p role="alert">当前权限不允许使用引领模式。</p>}
          {error && <p role="alert">{error} <button type="button" disabled={busy || loading || !allowed} onClick={() => void reload()}>重新载入</button></p>}
          {status && <p role="status">{status}</p>}
          {localSelected && <p>{localName} · {t("本机引领记录仅保留在当前页面；保存的学习卡片会同步到画布。")}</p>}
          {localSelected && local?.error && <p role="alert">{local.error}</p>}
          {localSelected && !agentReady && !busy && <p role="status">{local?.paired ? localPending ? t("本机 Agent 正在处理其他任务，请等待或在连接设置中取消。") : t("本机连接暂不可用，请检查连接设置。") : t("本机连接已断开，请重新配对或切换其他 API 链。")}</p>}
          {state.agent_task&&!busy&&<p role="status">{state.agent_task.question} · {!selectedAgent?.receiver_online?t("接收端未在线，任务已保留；启动平台接收脚本后自动继续。"):state.agent_task.progress||t("接收脚本在线，等待 Agent 处理并回传。") }</p>}
          {agentId&&!agentReady&&<p role="status">{t("Agent 连接不可用，请重新配置或切换内置模型。")}</p>}
        </div>
        
        <form onSubmit={event=>void submit(event)}>
          <label className="canvas-guide-input-label" htmlFor="canvas-learning-goal">{state.turns.length ? "继续对话" : "问题或目标"}</label>
          <textarea id="canvas-learning-goal" rows={2} maxLength={2000} value={question} disabled={busy || !!state.agent_task || !allowed}
            placeholder={state.turns.length ? "继续提问…" : "输入问题或目标…"}
            title={t("Enter 发送，Shift+Enter 换行")}
            onKeyDown={event => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault(); event.stopPropagation();
              if (!event.repeat && agentReady) void submit(null);
            }}
            onChange={event => { setQuestion(event.target.value); requestKey.current = null; }}/>
          <div className="canvas-guide-actions">
            <div className="canvas-guide-send-row">{busy || state.agent_task ? <button key="stop" type="button" disabled={applying} onClick={event => { event.preventDefault(); stop(); }}>{applying ? "保存中" : "停止"}</button>
              : <button key="send" className="primary-button" type="submit" disabled={!allowed || !ready || loading || !agentReady || !question.trim()}><Send size={13}/>{loading ? "读取中" : state.turns.length ? "发送" : "开始探索和构建"}</button>}<button type="button" ref={providerButton} className="canvas-guide-provider-circle" style={{"--guide-provider-color":localSelected?localColor:agentId?agentConnectionColor(agentId,selectedAgent?.display_no):"#b9d8f5"} as CSSProperties} aria-label={t("配置引领 API 链")} title={localSelected?localName:agentId?(selectedAgent?agentLabel(selectedAgent):t("Agent 连接不可用")):t("内置模型 API 链")} aria-expanded={providerOpen} disabled={!allowed} onClick={event=>{const rect=event.currentTarget.getBoundingClientRect();setProviderPosition({left:Math.max(12,Math.min(rect.right-320,window.innerWidth-332)),top:Math.max(12,Math.min(rect.top-330,window.innerHeight-362))});setProviderOpen(value=>!value);}}/></div>
            {providerOpen&&createPortal(<div className="canvas-guide-provider-overlay" onMouseDown={event=>{if(event.target===event.currentTarget){setProviderOpen(false);providerButton.current?.focus();}}} onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();setProviderOpen(false);providerButton.current?.focus();}}}><div className="canvas-guide-provider-settings" style={providerPosition} role="dialog" aria-label={t("引领 API 链")}><header><strong>{t("引领 API 链")}</strong><button type="button" autoFocus aria-label={t("关闭引领配置")} onClick={()=>{setProviderOpen(false);providerButton.current?.focus();}}>×</button></header>
              <button type="button" aria-pressed={!localSelected&&!agentId} disabled={busy||loading||!!cloudState.agent_task} onClick={()=>void chooseProvider(null)}><i style={{background:"#b9d8f5"}}/>{t("内置模型 API 链")}</button>
              {(local?.paired||localSelected) && <button type="button" aria-pressed={localSelected} disabled={busy||loading||!!cloudState.agent_task||!local?.paired} onClick={chooseLocal}><i style={{background:localColor}}/>{localName}{!local?.paired ? ` · ${t("已断开")}` : ""}</button>}
              {agents.rows.filter(row=>row.enabled&&row.usable).map(row=><button type="button" key={row.connection_id} aria-pressed={!localSelected&&agentId===row.connection_id} disabled={busy||loading||!!cloudState.agent_task||!row.can_manage||!row.usable||!row.enabled} onClick={()=>void chooseProvider(row.connection_id)}><i style={{background:agentConnectionColor(row.connection_id,row.display_no)}}/>{agentLabel(row)}{row.permission!=="write"?` · ${t("只读画布")}`:""}</button>)}
              <p>{t("内置模型生成回答和学习建议。选择 Agent 后共用项目上下文，同时参与引领，可能打断它当前的工作。")}</p>
              <CanvasAgentConnections canvasId={canvasId} canvasTitle={canvasTitle} canEdit={allowed} value={agents}/>
            </div></div>,document.body)}
            {memoryNotice&&<p role="status">{memoryNotice}{memoryPending&&<button type="button" disabled={busy||memoryBusy||!memoryEnabled} onClick={()=>void recordMemory({} as GuideTurn,memoryPending)}>{t("重试保存协作记忆")}</button>}</p>}
            {agentReadOnly&&<p role="status">{t("只读连接可接收问题和回复文字，不会创建卡片或修改画布。")}</p>}
            <div className="canvas-guide-options"><label><input type="checkbox" checked={autoCreate&&!agentReadOnly} disabled={busy||agentReadOnly} onChange={event => setAutoCreate(event.target.checked)}/>{localSelected?t("将回答保存为学习卡片"):"按需创建学习卡片/标注"}</label>
              <button className="canvas-guide-clear-history" type="button" aria-label={t("清空引领历史")} title={t("清空引领历史")}
                disabled={objectiveDisabled || !(state.turns.length || state.goal || partial || pendingTurn)} onClick={() => void clearHistory()}><Trash2 size={16}/></button></div>
            <div className="canvas-guide-options canvas-guide-foundations">
              <Puzzle className="canvas-guide-foundations-icon" size={16} strokeWidth={2} aria-hidden="true"/>
              <button type="button" title={t("结合整个画布，补充初学者需要了解的常识、基础概念与知识体系")}
                disabled={objectiveDisabled || !!state.agent_task || !agentReady || Boolean(question.trim())}
                onClick={()=>void submit(null,t("结合整个画布，帮我补全知识拼图：梳理初学者值得知道的常识、基础概念、先修知识和常见误区，用简明的解释、例子和知识体系说明它们与已有内容的联系。注重学习和理解，不必安排实践任务。"),true)}>{t("补全知识拼图")}</button>
            </div></div>
        </form>
      </section>
      <div className="canvas-guide-resize" role="separator" aria-label="调整指引与目标比例" aria-orientation="horizontal" aria-valuemin={30} aria-valuemax={80} aria-valuenow={ratio} aria-disabled={empty} tabIndex={empty ? -1 : 0}
        onPointerDown={event => { if (empty) return; dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
        onPointerMove={event => { if (dragging.current && split.current) { const rect = split.current.getBoundingClientRect(); setRatio(Math.max(30, Math.min(80, Math.round((event.clientY - rect.top) / rect.height * 100)))); } }}
        onPointerUp={event => { dragging.current = false; event.currentTarget.releasePointerCapture(event.pointerId); }} onLostPointerCapture={() => { dragging.current = false; }}
        onKeyDown={event => { if (empty) return; if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) { event.preventDefault(); setRatio(value => event.key === "Home" ? 30 : event.key === "End" ? 80 : Math.max(30, Math.min(80, value + (event.key === "ArrowUp" ? -5 : 5)))); } }}/>
      <section className="canvas-guide-objectives" aria-label="学习目标要点"><header><strong>目标要点</strong><small>{state.objectives.filter(item => item.done).length} / {state.objectives.length}</small>
        <button type="button" aria-label={t("新增目标")} title={t("新增目标")} disabled={objectiveDisabled || Boolean(objectiveDraft) || state.objectives.length >= 40} onClick={() => setObjectiveDraft({id:crypto.randomUUID(),text:"",action:"add"})}><Plus size={14}/></button>
        </header>
        <div>{state.objectives.map(item => <div key={item.id} className="canvas-objective-row">
          {objectiveDraft?.id === item.id ? editor : <><label className={item.done ? "is-done" : ""}><input type="checkbox" checked={item.done}
            disabled={objectiveDisabled || Boolean(objectiveDraft)} onChange={event => void changeObjective({ objective_id:item.id,done:event.target.checked })}/><span>{item.text}</span></label>
            <div className="canvas-objective-actions"><button type="button" aria-label={t("编辑目标")} title={t("编辑目标")} disabled={objectiveDisabled || Boolean(objectiveDraft)} onClick={() => setObjectiveDraft({id:item.id,text:item.text,action:"edit"})}><Pencil size={13}/></button>
            <button type="button" aria-label={t("删除目标")} title={t("删除目标")} disabled={objectiveDisabled || Boolean(objectiveDraft)} onClick={() => void changeObjective({objective_id:item.id,action:"delete"})}><Trash2 size={13}/></button></div></>}
        </div>)}{objectiveDraft?.action === "add" && editor}
        {!state.objectives.length && !objectiveDraft && <p>{t("可手动添加目标，或开始对话获取建议。")}</p>}</div>
      </section>
    </div>}
    <button className="canvas-guide-collapse" type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
      {collapsed ? <ChevronUp size={15}/> : <ChevronDown size={15}/>} {collapsed ? `展开引领${busy ? " · 正在生成" : ""}` : "收起引领"}</button>
  </aside>;
}
