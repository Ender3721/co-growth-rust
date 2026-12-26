import { generationFailure } from "./generationErrors";
import { t } from "./i18n";
export type AnswerProgress = { answer: string; expanded_explanation?: string };

export async function readAnswerStream<T>(response: Response, onProgress: (value: AnswerProgress) => void, signal?: AbortSignal, onActivity?: () => void): Promise<T> {
  if (!response.body) throw new Error(t("没有收到回答流"));
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder();
  let buffer = "", event = "", data: string[] = [], completed = false;
  let result: T | undefined;
  const dispatch = () => {
    if (!data.length) { event = ""; return; }
    let value;
    try { value = JSON.parse(data.join("\n")); } catch { throw generationFailure({code:"answer_stream_invalid",message:t("回答流格式错误")}); }
    data = [];
    if (event === "progress") {
      if (typeof value.answer !== "string" || (value.expanded_explanation != null && typeof value.expanded_explanation !== "string")) throw new Error(t("回答流格式错误"));
      onProgress(value);
    }
    if (event === "error") throw generationFailure(value);
    if (event === "done") { result = value; completed = true; }
    event = "";
  };
  try {
    while (!completed) {
      signal?.throwIfAborted();
      const part = await reader.read();
      signal?.throwIfAborted();
      if (!part.done) onActivity?.();
      if (part.done) break;
      buffer += decoder.decode(part.value, { stream: true });
      if (buffer.length > 2000000) throw new Error(t("回答流过大"));
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end).replace(/\r$/, ""); buffer = buffer.slice(end + 1);
        if (!line) dispatch();
        else if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        if (completed) break;
      }
    }
    if (!completed) throw generationFailure({ code: "answer_stream_interrupted", message: t("连接已中断，回答尚未完成，请重试") });
    return result as T;
  } finally { signal?.removeEventListener("abort", cancel); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
