import { objectOf } from "./canvasObjects";
import { displayedNode } from "./canvasPresentation";
import type { CanvasDraft } from "./types";
import { t } from "./i18n";

export type LocalCanvasCommand = { request_id: string; binding_id: string; expected_revision: number; nodes: { id: string; x: number; y: number }[] };
export type LocalCanvasThread = { id: string; title: string; cwd: string };
export type LocalCanvasTask = { id: string; question: string; status: "queued" | "dispatching" | "dispatched" | "running" | "completed" | "cancelled" | "failed"; answer?: string; thread_title?: string };
export type LocalCanvasStatus = { connection_id: string; binding_id: string; permission: "read" | "write"; connected: boolean; task?: LocalCanvasTask | null;
  listener?: { available: boolean; enabled: boolean; name: string; thread_binding_available?: boolean; thread?: LocalCanvasThread | null } };
export type LocalCanvasReceipt = { request_id: string; ok: boolean; error?: string; applied?: boolean; saved?: boolean; moved?: number };
export type LocalCanvasInput = CanvasDraft & { selectedNodeIds: string[] };

export function localCanvasSnapshot(canvasId: string, input: LocalCanvasInput) {
  if (input.nodes.length > 10000) throw new Error("本机直连试用版暂支持最多 10000 个画布元素。");
  return {
    canvas_id: canvasId, title: input.title, selected_node_ids: input.selectedNodeIds,
    nodes: input.nodes.map(node => {
      const shown = displayedNode(node), drawing = objectOf(node);
      return { id: node.id, type: drawing ? drawing.kind : node.type, title: node.title, content: node.content.slice(0, 60000),
        content_truncated: node.content.length > 60000, comment: "",
        source_term: node.sourceTerm || "", parent_node_id: node.parentNodeId || null,
        x: shown.x, y: shown.y, width: shown.width ?? null, height: shown.height ?? null, position_locked: Boolean(drawing && node.locked) };
    }),
    edges: input.edges.map(({ id, source, target, label, directed }) => ({ id, source, target, label, ...(directed === false && { directed }) }))
  };
}

export function validateLocalMove(command: LocalCanvasCommand, input: CanvasDraft) {
  if (!command || typeof command.request_id !== "string" || !Number.isInteger(command.expected_revision)
    || !Array.isArray(command.nodes) || !command.nodes.length || command.nodes.length > 1000) throw new Error("本机卡片移动请求无效。");
  const ids = new Set<string>(), available = new Map(input.nodes.map(node => [node.id, node]));
  for (const item of command.nodes) {
    if (!item || Object.keys(item).sort().join(",") !== "id,x,y" || typeof item.id !== "string" || ids.has(item.id)) throw new Error("本机卡片移动请求无效。");
    const node = available.get(item.id);
    if (!node) throw new Error("目标卡片已不存在，请重新读取画布。");
    if (objectOf(node) && node.locked) throw new Error("目标图形已锁定位置。");
    if (![item.x, item.y].every(value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 10000000)) throw new Error("目标坐标无效。");
    ids.add(item.id);
  }
}

export async function localBridgeRequest<T>(port: number, path: string, body: unknown, token = "", signal?: AbortSignal, keepalive = false): Promise<T> {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !path.startsWith("/web/")) throw new Error("本机端口无效。");
  const timeout = AbortSignal.timeout(path === "/web/pair" ? 60000 : 8000);
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST", mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", keepalive,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  const value = await response.json();
  if (!response.ok) {
    const messages: Record<string, string> = {
      pair_code_expired: t("配对码已超过10分钟，请运行 python local-bridge.py pair-code 获取新码。"),
      pair_code_mismatch: t("配对码与当前桥接不匹配，请运行 python local-bridge.py status 核对当前码，不要重复启动桥接。"),
      canvas_already_paired: t("桥接已配对画布，请使用已连接的本机圆圈，或先断开后重新配对。")
    };
    throw Object.assign(new Error(messages[value.error_code] || value.error || t("本机连接失败。")), { status: response.status });
  }
  return value;
}
