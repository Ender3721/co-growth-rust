import { usageErrorMessage } from "./usageErrors";
import { clearGenerationNotices, trackGeneration } from "./generationCache";
import { t } from "./i18n";
import { readAnswerStream, type AnswerProgress } from "./answerStream";
import { appFetch, sessionKey, serverIdentity } from "./nativeTransport";
import { canvasSnapshotCache } from "./canvasCache";
import { linkedGraphCache } from "./linkedGraphCache";
import { cardClusterSnapshotCache, invalidatesClusterSnapshot, invalidateClusterSnapshot } from "./cardClusterCache";
// Same-origin is the safe default: Vite proxies /api locally and production can
// route /api to Express. VITE_API_BASE remains available for split deployments.
const API_BASE = "";
export const apiServerIdentity = new URL(`${API_BASE}/api`, serverIdentity || "http://localhost").href;

let verifiedSessionToken = sessionStorage.getItem(sessionKey) ?? "";
const changedSession = () => Object.assign(new Error(t("登录状态正在同步，请稍后重试。")), { code: "session_changed" });
function requestToken(path: string) {
  const token = session.token;
  const authPath = path.split("?")[0];
  const verifying = ["/auth/me", "/auth/login", "/auth/register"].includes(authPath)
    || authPath.startsWith("/auth/email-verification/") || authPath.startsWith("/auth/password-reset/");
  if (token !== verifiedSessionToken && !verifying) throw changedSession();
  return token;
}
function requireRequestSession(token: string) { if (session.token !== token) throw changedSession(); }

export const session = {
  get token() { return sessionStorage.getItem(sessionKey) ?? ""; },
  set token(value: string) { if (value !== this.token) { clearGenerationNotices(); canvasSnapshotCache.resetSession(); linkedGraphCache.resetSession(); cardClusterSnapshotCache.resetSession(); } verifiedSessionToken = value; value ? sessionStorage.setItem(sessionKey, value) : sessionStorage.removeItem(sessionKey); },
  clear(expectedToken = sessionStorage.getItem(sessionKey) ?? "") { if (this.token !== expectedToken) return false; clearGenerationNotices(); canvasSnapshotCache.resetSession(); linkedGraphCache.resetSession(); cardClusterSnapshotCache.resetSession(); verifiedSessionToken = ""; sessionStorage.removeItem(sessionKey); localStorage.removeItem("cg.user"); return true; }
};
if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.key === sessionKey || event.key === null) { clearGenerationNotices(); canvasSnapshotCache.resetSession(); linkedGraphCache.resetSession(); cardClusterSnapshotCache.resetSession(); }
});

const anonymousKey = `cg.anonymous:${API_BASE || serverIdentity}`;
let anonymousPending: Promise<string> | undefined;
export async function anonymousToken() {
  try {
    const saved = JSON.parse(localStorage.getItem(anonymousKey) || "null");
    if (saved?.token && Date.parse(saved.expires_at) > Date.now() + 60000) return saved.token as string;
  } catch { /* Renew invalid local state. */ }
  if (!anonymousPending) anonymousPending = api<{ token: string; expires_at: string }>("/anonymous/session", { method: "POST" })
    .then(payload => { localStorage.setItem(anonymousKey, JSON.stringify(payload)); return payload.token; })
    .finally(() => { anonymousPending = undefined; });
  return anonymousPending;
}

const anonymousQuestionPaths = new Set(["/explain", "/follow-up", "/canvas-standalone-question", "/canvas-conversation-question"]);

export function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  return trackGeneration(path, options.method || "GET", () => requestApi<T>(path, options));
}
export type ConditionalApiResult<T> = { status: 304 } | { status: 200; data: T };
// Opt-in GET only; ordinary API/mobile/share consumers retain their JSON contract.
export function apiConditionalGet<T>(path: string, options: { signal: AbortSignal; revision?: string; headers?: HeadersInit }): Promise<ConditionalApiResult<T>> {
  const headers = new Headers(options.headers);
  if (options.revision) headers.set("if-none-match", options.revision);
  return requestApi<ConditionalApiResult<T>>(path, { method: "GET", headers, signal: options.signal, cache: "no-store" }, false, true);
}
async function requestApi<T>(path: string, options: RequestInit = {}, renewedAnonymous = false, conditional = false): Promise<T> {
  const token = requestToken(path);
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);
  const anonymous = !headers.has("authorization") && anonymousQuestionPaths.has(path);
  if (anonymous) headers.set("x-cg-anonymous-token", await anonymousToken());
  let response: Response;
  let text: string;
  try {
    response = await appFetch(`${API_BASE}/api${path}`, { ...options, headers });
    // Fetch resolves at the headers. Reading a large body can still fail or be aborted.
    text = await response.text();
  } catch (error) {
    requireRequestSession(token);
    if (error instanceof Error && error.message === "offline_read_only") throw error;
    if (options.signal?.aborted || error instanceof DOMException && error.name === "AbortError") throw new Error("request_timeout");
    window.dispatchEvent(new Event("cg-api-unreachable"));
    throw new Error("api_unreachable");
  }
  requireRequestSession(token);
  if (conditional && response.status === 304) return { status: 304 } as T;
  let payload: any = {};
  try { payload = text ? JSON.parse(text) : {}; } catch {
    if (response.ok) throw new Error("invalid_api_response");
    payload = { error: text };
  }
  if (!response.ok) {
    if (anonymous && !renewedAnonymous && payload.error === "anonymous_session_required") {
      localStorage.removeItem(anonymousKey);
      return requestApi<T>(path, options, true);
    }
    const error = new Error(usageErrorMessage(payload.error || t("请求失败 ({0})", response.status)));
    if (path === "/auth/me" && response.status === 502 && response.headers.get("x-cg-offline") === "cards") {
      Object.assign(error, { offlineCards: payload.offline_cards });
    }
    Object.assign(error, { code: payload.error, status: response.status, sessionToken: token, remaining_attempts: payload.remaining_attempts, locked_until: payload.locked_until, retry_after_seconds: payload.retry_after_seconds });
    throw error;
  }
  if (path === "/auth/me" && token && typeof payload.user?.id === "string") verifiedSessionToken = token;
  if (invalidatesClusterSnapshot(path, options.method || "GET")) invalidateClusterSnapshot();
  if (/^\/spaces\/personal\/(commands\/|objects\/[^/]+\/favorite$)/.test(path)
      && (options.method === "PUT" || options.method === "POST") && !String(options.body).includes('"action":"preview"')) {
    window.dispatchEvent(new Event("cg-local-write"));
  }
  return (conditional ? { status: 200, data: payload } : payload) as T;
}

export function post<T>(path: string, body?: unknown, options: RequestInit = {}) {
  return api<T>(path, { ...options, method: "POST", body: JSON.stringify(body ?? {}) });
}

export async function uploadEngineeringFile(file: File, relativePath?: string, teamId?: string) {
  const token = requestToken("/cards/engineering-file");
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "x-file-name": encodeURIComponent(file.name),
    "x-file-type": file.type || "application/octet-stream",
    "x-relative-path": encodeURIComponent(relativePath || file.name)
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (teamId) headers.set("x-team-id", teamId);
  let response: Response;
  try {
    response = await appFetch(`${API_BASE}/api/cards/engineering-file`, { method: "POST", headers, body: file });
  } catch {
    throw new Error("api_unreachable");
  }
  const payload = await response.json().catch(() => ({}));
  requireRequestSession(token);
  if (!response.ok) throw new Error(usageErrorMessage(payload.error || t("请求失败 ({0})", response.status)));
  return payload as { card_id: string; version: number; file_name: string; relative_path: string };
}

export function fetchEngineeringFile(cardId: string, workspaceId?: string) {
  const query = workspaceId ? `?team_id=${encodeURIComponent(workspaceId)}` : "";
  return fetchPrivateFile(`/cards/${encodeURIComponent(cardId)}/file${query}`);
}

export async function fetchPrivateFile(path: string, signal?: AbortSignal) {
  const token = requestToken(path);
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await appFetch(`${API_BASE}/api${path}`, { headers, signal });
  } catch { throw new Error("api_unreachable"); }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    requireRequestSession(token);
    throw new Error(usageErrorMessage(payload.error || t("请求失败 ({0})", response.status)));
  }
  const file = await response.blob(); requireRequestSession(token); return file;
}

export async function uploadEngineeringFileBatch(
  items: Array<{ path: string; file: File }>,
  onProgress?: (index: number, total: number, file: File) => void
) {
  if (!items.length) return new Map<string, string>();
  const token = requestToken("/cards/engineering-file");
  const oversized = items.find((item) => item.file.size > 20 * 1024 * 1024);
  if (oversized) throw new Error(t("{0} 超过单文件 20 MB 上限", oversized.file.name));
  const empty = items.find((item) => item.file.size < 1);
  if (empty) throw new Error(t("{0} 是空文件，无法上传", empty.file.name));
  const usage = await api<{ remaining_bytes: number | null; unlimited: boolean }>("/storage/usage");
  const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);
  if (!usage.unlimited && totalBytes > Number(usage.remaining_bytes || 0)) {
    throw new Error(t("存储空间不足：本次所选文件超过剩余容量，请清理不需要的附件"));
  }
  const cardIds = new Map<string, string>();
  for (let index = 0; index < items.length; index += 1) {
    requireRequestSession(token);
    const item = items[index];
    onProgress?.(index + 1, items.length, item.file);
    const uploaded = await uploadEngineeringFile(item.file, item.path);
    cardIds.set(item.path, uploaded.card_id);
  }
  return cardIds;
}

export async function uploadPdfDocument(file: File, projectName?: string) {
  const token = requestToken("/documents/pdf");
  const headers = new Headers({
    "content-type": "application/pdf",
    "x-file-name": encodeURIComponent(file.name),
    "x-project-name": encodeURIComponent(projectName?.trim() || file.name.replace(/\.pdf$/i, ""))
  });
  if (token) headers.set("authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/documents/pdf`, { method: "POST", headers, body: file });
  } catch { throw new Error("api_unreachable"); }
  const payload = await response.json().catch(() => ({}));
  requireRequestSession(token);
  if (!response.ok) throw new Error(usageErrorMessage(payload.error || t("请求失败 ({0})", response.status)));
  return payload as { document_id: string; project_name: string; file_name: string; file_size: number; parsed_status: "pending"; page_count: number };
}

export async function fetchDocumentFile(documentId: string) {
  const token = requestToken("/documents/file");
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/documents/${documentId}/file`, { headers });
  } catch { throw new Error("api_unreachable"); }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    requireRequestSession(token);
    throw new Error(usageErrorMessage(payload.error || t("请求失败 ({0})", response.status)));
  }
  const file = await response.arrayBuffer(); requireRequestSession(token); return file;
}


import { generationFailure } from "./generationErrors";

// Opt-in stream transport. Existing API consumers retain their JSON contract.
export function postStream<T>(path: string, body: Record<string, unknown>, onProgress: (value: AnswerProgress) => void, signal?: AbortSignal): Promise<T> {
  return trackGeneration(path, "POST", () => requestStream<T>(path, body, onProgress, signal));
}
async function requestStream<T>(path: string, body: Record<string, unknown>, onProgress: (value: AnswerProgress) => void, signal?: AbortSignal, renewed = false): Promise<T> {
  const token = requestToken(path);
  const headers = new Headers({ "content-type": "application/json", accept: "text/event-stream" });
  if (token) headers.set("authorization", `Bearer ${token}`);
  const anonymous = !token && anonymousQuestionPaths.has(path);
  if (anonymous) headers.set("x-cg-anonymous-token", await anonymousToken());
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  const timer = setTimeout(() => controller.abort(generationFailure({ code: "request_timeout", message: "本次生成达到总时限，已停止。" })), 660000);
  let idle = setTimeout(() => controller.abort(generationFailure({code:"connection_timeout",message:"等待服务器响应超时。"})), 120000);
  const activity = () => { clearTimeout(idle); idle = setTimeout(() => controller.abort(generationFailure({code:"connection_idle_timeout",message:"网络连接长时间没有响应，回答尚未完成。"})), 45000); };
  if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
  try {
  controller.signal.throwIfAborted();
  const response = await appFetch(`${API_BASE}/api${path}`, {
    method: "POST", headers, body: JSON.stringify({ ...body, stream: true }), signal: controller.signal
  });
  controller.signal.throwIfAborted();
  activity();
  requireRequestSession(token);
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    requireRequestSession(token);
    if (anonymous && !renewed && response.status === 401 && payload.error === "anonymous_session_required") {
      localStorage.removeItem(anonymousKey);
      return requestStream<T>(path, body, onProgress, signal, true);
    }
    throw Object.assign(generationFailure(payload, response.status, response.headers.get("x-request-id")), { sessionToken: token });
  }
  // Rolling upgrades / mock APIs may still return one JSON response. Never resubmit.
  const result = !response.headers.get("content-type")?.includes("text/event-stream") ? await response.json() as T
    : await readAnswerStream<T>(response, value => { requireRequestSession(token); onProgress(value); }, controller.signal, activity);
  requireRequestSession(token); return result;
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason;
    if (error instanceof TypeError) throw generationFailure({ code: "network_error", message: "网络连接失败或中断，已保留收到的内容。" });
    throw error;
  } finally { clearTimeout(timer); clearTimeout(idle); signal?.removeEventListener("abort", abort); }
}
