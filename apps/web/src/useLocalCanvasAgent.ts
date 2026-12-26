import { useEffect, useRef, useState } from "react";
import { localBridgeRequest, localCanvasSnapshot, type LocalCanvasCommand, type LocalCanvasInput, type LocalCanvasReceipt, type LocalCanvasStatus, type LocalCanvasThread, type LocalCanvasTask } from "./localCanvasBridge";
import { t } from "./i18n";

type Link = { port: number; token: string; connection_id: string; binding_id: string; permission: "read" | "write"; canvasId: string; authKey: string };
type Options = { canvasId: string; authKey: string; allowed: boolean; read: () => LocalCanvasInput; flush: () => void;
  apply: (command: LocalCanvasCommand, valid: () => boolean) => Promise<Omit<LocalCanvasReceipt, "request_id">> };

export function useLocalCanvasAgent(options: Options) {
  const latest = useRef(options); latest.current = options;
  const active = useRef<Link | null>(null), connecting = useRef<AbortController | null>(null);
  const [link, setLink] = useState<Link | null>(null), [status, setStatus] = useState<LocalCanvasStatus | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [bridgePort, setBridgePort] = useState(49627);
  const statusRef = useRef<LocalCanvasStatus | null>(null), guideRunning = useRef(false);
  const captureCache = useRef<{ input: LocalCanvasInput; signature: string; snapshot: ReturnType<typeof localCanvasSnapshot> & { revision: number } } | undefined>(undefined);
  const current = (item: Link) => active.current === item && latest.current.allowed && latest.current.canvasId === item.canvasId && latest.current.authKey === item.authKey;
  const publish = (value: LocalCanvasStatus) => { statusRef.current = value; setStatus(old => JSON.stringify(old) === JSON.stringify(value) ? old : value); };
  const capture = () => {
    const input = latest.current.read(), old = captureCache.current;
    if (old && old.input.nodes === input.nodes && old.input.edges === input.edges && old.input.title === input.title && old.input.selectedNodeIds === input.selectedNodeIds) return old.snapshot;
    const value = localCanvasSnapshot(latest.current.canvasId, input), signature = JSON.stringify(value);
    const snapshot = { ...value, revision: (old?.snapshot.revision || 0) + (old?.signature === signature ? 0 : 1) };
    captureCache.current = { input, signature, snapshot };
    return snapshot;
  };
  function detach(item: Link) {
    if (active.current === item) { active.current = null; statusRef.current = null; setLink(null); setStatus(null); }
    void localBridgeRequest(item.port, "/web/disconnect", {}, item.token, undefined, true).catch(() => {});
  }
  function disconnect() {
    connecting.current?.abort(); connecting.current = null;
    if (active.current) detach(active.current);
    setBusy(false); setError("");
  }
  useEffect(() => {
    const item = active.current;
    if (item && !current(item)) detach(item);
    return () => { connecting.current?.abort(); if (active.current) detach(active.current); };
  }, [options.canvasId, options.authKey, options.allowed]);

  useEffect(() => {
    if (!link) return;
    const controller = new AbortController(), receipts = new Map<string, LocalCanvasReceipt>();
    let timer: ReturnType<typeof setTimeout>, sentRevision = 0, outgoing: LocalCanvasReceipt[] = [];
    const tick = async () => {
      if (!current(link) || controller.signal.aborted) return;
      try {
        const snapshot = capture(), sending = outgoing;
        const value = await localBridgeRequest<LocalCanvasStatus & { commands: LocalCanvasCommand[] }>(link.port, "/web/poll",
          { ...(snapshot.revision !== sentRevision ? { snapshot } : {}), results: sending }, link.token, controller.signal);
        if (!current(link) || controller.signal.aborted) return;
        sentRevision = snapshot.revision; outgoing = outgoing.filter(item => !sending.includes(item));
        const { commands, ...publicStatus } = value; publish(publicStatus); setError("");
        for (const command of commands) {
          if (!current(link) || controller.signal.aborted) break;
          let result = receipts.get(command.request_id);
          if (!result) {
            try {
              if (link.permission !== "write") throw new Error(t("本机连接为只读，不能移动卡片。"));
              latest.current.flush();
              if (command.binding_id !== link.binding_id || capture().revision !== command.expected_revision) throw new Error(t("画布已变化，请重新读取后提交位置。"));
              const applied = await latest.current.apply(command, () => current(link) && !controller.signal.aborted);
              result = { request_id: command.request_id, ...applied };
            } catch (failure) { result = { request_id: command.request_id, ok: false, error: failure instanceof Error ? failure.message : t("本机操作失败。") }; }
            receipts.set(command.request_id, result);
          }
          outgoing.push(result);
        }
      } catch (failure) {
        if (!current(link) || controller.signal.aborted) return;
        setStatus(old => old && { ...old, connected: false });
        setError((failure as { status?: number }).status ? (failure as Error).message : t("本机桥接暂未连接，请确认程序正在运行，并允许浏览器访问本地网络。"));
        if ((failure as { status?: number }).status === 403) detach(link);
      } finally {
        if (current(link) && !controller.signal.aborted) timer = setTimeout(() => void tick(), outgoing.length ? 30 : 1200);
      }
    };
    void tick();
    const leave = () => { if (active.current === link) detach(link); };
    window.addEventListener("pagehide", leave);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("pagehide", leave); };
  }, [link]);

  async function connect(port: number, code: string, permission: "read" | "write") {
    if (!latest.current.allowed || connecting.current || active.current) return;
    const request = new AbortController(); connecting.current = request; setBusy(true); setError("");
    const scope = { canvasId: latest.current.canvasId, authKey: latest.current.authKey };
    try {
      let permissionState: PermissionState = "prompt";
      try { permissionState = (await navigator.permissions.query({ name: "loopback-network" as PermissionName })).state; } catch { /* Older browsers prompt on the connection request itself. */ }
      if (permissionState === "denied") throw Object.assign(new Error(t("浏览器已阻止本机访问，请在此网站的权限设置中允许回环网络或本地网络访问。")), { status: 403 });
      latest.current.flush(); captureCache.current = undefined; capture();
      const result = await localBridgeRequest<LocalCanvasStatus & { web_token: string }>(port, "/web/pair", { code, canvas_id: scope.canvasId, permission }, "", request.signal);
      const item: Link = { ...scope, port, permission, token: result.web_token, connection_id: result.connection_id, binding_id: result.binding_id };
      if (request.signal.aborted || !latest.current.allowed || scope.canvasId !== latest.current.canvasId || scope.authKey !== latest.current.authKey) { detach(item); return; }
      active.current = item; setBridgePort(port); setLink(item);
    } catch (failure) {
      if (!request.signal.aborted) setError((failure as { status?: number }).status ? (failure as Error).message : t("无法连接本机桥接，请启动程序并允许浏览器访问本地网络。"));
    } finally { if (connecting.current === request) { connecting.current = null; setBusy(false); } }
  }
  async function task(question: string, cancel = false) {
    const item = active.current;
    if (!item || !current(item) || busy || (!cancel && guideRunning.current)) return;
    setBusy(true); setError("");
    try {
      if (!cancel) latest.current.flush();
      const value = await localBridgeRequest<LocalCanvasStatus>(item.port, cancel ? "/web/cancel" : "/web/task", cancel ? {} : { question, snapshot: capture() }, item.token);
      if (current(item)) publish(value);
    } catch (failure) { if (current(item)) setError(failure instanceof Error ? failure.message : t("本机操作失败。")); }
    finally { setBusy(false); }
  }
  async function runGuideTask(question: string, signal: AbortSignal, progress: (task: LocalCanvasTask) => void) {
    const item = active.current;
    if (!item || !current(item) || busy || guideRunning.current) throw new Error(t("本机连接不可用或正在处理其他任务。"));
    signal.throwIfAborted(); guideRunning.current = true;
    let id: string | undefined;
    try {
      latest.current.flush();
      // Keep the acknowledgement even if the caller stops, so we can cancel the exact submitted task.
      const value = await localBridgeRequest<LocalCanvasStatus>(item.port, "/web/task", { question, snapshot: capture() }, item.token);
      id = value.task?.id;
      if (!id || !current(item)) throw new Error(t("本机连接已改变，请重新发送。"));
      publish(value);
      while (true) {
        signal.throwIfAborted();
        if (!current(item)) throw new Error(t("本机连接已改变，请重新发送。"));
        const result = statusRef.current?.task;
        if (result?.id !== id) throw new Error(t("本机任务已取消或被替换。"));
        progress(result);
        if (result.status === "completed") return result;
        if (result.status === "failed" || result.status === "cancelled") throw new Error(result.answer || t("本机任务已取消或被替换。"));
        await new Promise<void>(resolve => setTimeout(resolve, 250));
      }
    } finally {
      if (signal.aborted && id && current(item) && statusRef.current?.task?.id === id
        && !["completed", "failed", "cancelled"].includes(statusRef.current.task.status)) {
        try { const result = await localBridgeRequest<LocalCanvasStatus>(item.port, "/web/cancel", {}, item.token); if (current(item)) publish(result); }
        catch { /* The panel still exposes the task and its cancellation action if the bridge is offline. */ }
      }
      guideRunning.current = false;
    }
  }
  async function setAutoReceive(enabled: boolean) {
    const item = active.current;
    if (!item || !current(item) || busy) return;
    setBusy(true); setError("");
    try {
      const value = await localBridgeRequest<LocalCanvasStatus>(item.port, "/web/listener", { enabled }, item.token);
      if (current(item)) publish(value);
    } catch (failure) { if (current(item)) setError(failure instanceof Error ? failure.message : t("本机操作失败。")); }
    finally { setBusy(false); }
  }
  async function listThreads(search: string, cursor?: string) {
    const item = active.current;
    if (!item || !current(item)) throw new Error(t("本机连接失败。"));
    const result = await localBridgeRequest<{ threads: LocalCanvasThread[]; next_cursor?: string | null }>(item.port, "/web/threads", { search, cursor }, item.token);
    if (!current(item)) throw new Error(t("本机连接失败。"));
    return result;
  }
  async function bindThread(threadId: string | null) {
    const item = active.current;
    if (!item || !current(item) || busy) return false;
    setBusy(true); setError("");
    try {
      const result = await localBridgeRequest<LocalCanvasStatus>(item.port, "/web/thread", { thread_id: threadId }, item.token);
      if (current(item)) { publish(result); return true; }
    } catch (failure) { if (current(item)) setError(failure instanceof Error ? failure.message : t("本机操作失败。")); }
    finally { setBusy(false); }
    return false;
  }
  return { paired: Boolean(link), port: bridgePort, status, error, busy, connect, disconnect, setAutoReceive, listThreads, bindThread, runGuideTask, sendTask: (question: string) => task(question), cancelTask: () => task("", true) };
}
export type LocalCanvasAgent = ReturnType<typeof useLocalCanvasAgent>;
