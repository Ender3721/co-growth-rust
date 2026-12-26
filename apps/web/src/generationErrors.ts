import { usageErrorMessage } from "./usageErrors";

type Failure = { code?: string; error?: string; message?: string; http_status?: number; request_id?: string;
  provider_code?: string; transport_code?: string; finish_reason?: string; issues?: Array<{path: string; code?: string; message: string}> };
export function generationFailure(value: Failure, status?: number, requestId?: string | null) {
  const code = value.code || value.error;
  const fallback = code === "ai_provider_invalid_json" ? "模型返回的回答格式有误，无法完成解析。请重新生成。" : code;
  const message = usageErrorMessage(value.message && value.message !== code ? value.message : fallback || "回答生成中断，请重试。");
  const details = { ...value, code, http_status: value.http_status || status, request_id: value.request_id || requestId || undefined };
  return Object.assign(new Error(message), details, { message });
}
export function generationFailureText(error: unknown) {
  const value = error as Failure | null;
  return [error instanceof Error ? error.message : "回答生成中断，请重试。",
    value?.code ? `错误代码：${value.code}` : "",
    value?.provider_code ? `模型错误码：${value.provider_code}` : "",
    value?.http_status ? `HTTP 状态：${value.http_status}` : "",
    value?.request_id ? `请求标识：${value.request_id}` : "",
    value?.transport_code ? `连接错误码：${value.transport_code}` : "",
    value?.finish_reason ? `模型结束原因：${value.finish_reason}` : "",
    ...(value?.issues || []).map(issue => `${issue.path || "请求"}：${issue.message}${issue.code ? `（${issue.code}）` : ""}`)
  ].filter(Boolean).join("\n\n");
}
