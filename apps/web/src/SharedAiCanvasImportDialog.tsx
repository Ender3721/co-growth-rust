import { t, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, Download, LoaderCircle, Network, Sparkles, X } from "lucide-react";
import type { ShareAdapterCodeResponse, ShareAdapterHistory } from "@co-growth/contracts/share-import";
import type { SharedAiCanvasDirection } from "./sharedAiCanvasLayout";
import { isNamedChat, type SpeakerMessage, type SpeakerSide } from "./conversationSpeakers";
import { SpeakerImportFields, useSpeakerImport } from "./SpeakerImportFields";
import { api } from "./api";
import "./sharedAiCanvasImport.css";

export type CanvasConversationImport = string | { messages: SpeakerMessage[]; sides: ReadonlyMap<string, SpeakerSide> };

export function SharedAiCanvasImportDialog({ onClose, onImport }: {
  onClose: () => void;
  onImport: (input: CanvasConversationImport, direction: SharedAiCanvasDirection, autoAdapt: boolean) => Promise<void>;
}) {
  useUiLanguage();
  const [input, setInput] = useState("");
  const [splitMode, setSplitMode] = useState("auto");
  const chat = useSpeakerImport(splitMode === "share" ? "" : input);
  const bySpeaker = splitMode === "speakers" || (splitMode === "auto" && isNamedChat(chat.parsed, [...chat.sides.keys()]));
  const chatError = bySpeaker && (chat.parsed.error || (chat.parsed.messages.length > 500 ? t("一次最多导入 500 条发言，请分批处理。") : ""));
  const [pendingDirection, setPendingDirection] = useState<SharedAiCanvasDirection>("down");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [autoAdapt, setAutoAdapt] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ShareAdapterHistory>();
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [codes, setCodes] = useState<Record<string, ShareAdapterCodeResponse>>({});
  const [codeLoading, setCodeLoading] = useState<Record<string, boolean>>({});
  const [codeErrors, setCodeErrors] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function loadHistory() {
    if (historyLoading) return;
    setHistoryLoading(true); setHistoryError("");
    try {
      const value = await api<ShareAdapterHistory>("/shared-ai/adapters", { cache: "no-store" });
      if (mounted.current) setHistory(value);
    } catch (reason) {
      if (mounted.current) setHistoryError(reason instanceof Error ? sharedAiImportError(reason.message) : t("读取适配记录失败"));
    } finally { if (mounted.current) setHistoryLoading(false); }
  }

  async function loadCode(id: string) {
    if (codes[id] || codeLoading[id]) return;
    setCodeLoading(value => ({ ...value, [id]: true }));
    setCodeErrors(value => ({ ...value, [id]: "" }));
    try {
      const value = await api<ShareAdapterCodeResponse>(`/shared-ai/adapters/${encodeURIComponent(id)}/code`, { cache: "no-store" });
      if (mounted.current) setCodes(current => ({ ...current, [id]: value }));
    } catch (reason) {
      if (mounted.current) setCodeErrors(value => ({ ...value, [id]: reason instanceof Error ? sharedAiImportError(reason.message) : t("读取解析代码失败") }));
    } finally { if (mounted.current) setCodeLoading(value => ({ ...value, [id]: false })); }
  }

  function downloadCode(id: string) {
    const code = codes[id];
    if (!code) return;
    const url = URL.createObjectURL(new Blob([code.code], { type: "text/javascript;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `share-parser-${id.replace(/[^a-z0-9_-]/gi, "_")}.js`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim() || submitting || chatError || (bySpeaker && !chat.parsed.messages.length)) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const direction = submitter instanceof HTMLButtonElement && submitter.value === "right" ? "right" : "down";
    setPendingDirection(direction);
    setSubmitting(true);
    setError("");
    try {
      await onImport(bySpeaker ? { messages: chat.parsed.messages, sides: chat.sides } : input.trim(), direction, autoAdapt);
      onClose();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t("AI 对话导入失败");
      setError(sharedAiImportError(message));
      if (historyOpen) void loadHistory();
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}>
    <section className="confirm-dialog shared-ai-import-dialog" role="dialog" aria-modal="true" aria-labelledby="shared-ai-import-title">
      <button className="dialog-close" onClick={onClose} disabled={submitting} aria-label={t("关闭")}><X size={17} /></button>
      <header>
        <span><Sparkles size={13} /> CHAT TO CANVAS</span>
        <h2 id="shared-ai-import-title">{t("根据导入对话创建结构")}</h2>
        <p>{t("支持 WorkBuddy、ChatGPT / Codex、元宝、Gemini、Kimi、豆包和千问分享链接，也可粘贴微信等聊天记录或 JSON 消息数组。")}</p>
      </header>
      <form data-tour="import-form" aria-busy={submitting} onSubmit={submit}>
        <label htmlFor="shared-ai-source">{t("分享链接或对话内容")}</label>
        <textarea
          id="shared-ai-source"
          autoFocus
          value={input}
          disabled={submitting}
          onChange={(event) => { setInput(event.target.value); setError(""); }}
          placeholder={t("粘贴公开分享链接，或：\n用户：第一个问题\nAI：第一个回答\n\n微信聊天记录：\n发言人\n2026年11月13日 18:29\n消息内容")}
          maxLength={2_000_000}
        />
        <label>{t("分点方式")}<select value={splitMode} disabled={submitting} onChange={event => setSplitMode(event.target.value)}>
          <option value="auto">{t("自动识别")}</option><option value="speakers">{t("按发言人拆分")}</option><option value="share">{t("分享链接或 AI 问答")}</option>
        </select></label>
        {bySpeaker ? <SpeakerImportFields state={chat} disabled={submitting}/> : <>
        <div className="shared-ai-import-map"><Network size={17} /><span>{t("问答按组创建卡片；微信按消息创建卡片，保留发言人与时间。卡片按原对话顺序连接。")}</span></div>
        <label className="shared-ai-adapt-option"><input type="checkbox" checked={autoAdapt} disabled={submitting} onChange={event => setAutoAdapt(event.target.checked)} /><span>{t("解析失败时用 AI 生成可复用解析器")}</span></label>
        <p className="shared-ai-adapt-hint">{t("首次适配会消耗 AI 额度；成功保存后，同类页面直接使用解析代码。")}</p>
        <details className="shared-ai-adapt-scope"><summary>{t("适配范围")}</summary><p>{t("仅适配可读取的 JSON 或内嵌 JSON 页面。登录受限、内容不可访问的链接会记录为待适配，可在记录中查看原因。")}</p></details>
        </>}
        {(chatError || error) && <p className="form-error" role="alert">{chatError || error}</p>}
        <footer>
          <button data-tour="cancel-import" type="button" className="secondary-button" onClick={onClose} disabled={submitting}>{t("取消")}</button>
          <div className="shared-ai-import-actions">
            <button type="submit" name="direction" value="down" className="primary-button" disabled={submitting || !input.trim() || !!chatError}>{submitting && pendingDirection === "down" ? <><LoaderCircle className="spin" size={17} />{t("正在读取并创建")}</> : <><ArrowDown size={17} />{t("向下创建结构")}</>}</button>
            <button type="submit" name="direction" value="right" className="primary-button" disabled={submitting || !input.trim() || !!chatError}>{submitting && pendingDirection === "right" ? <><LoaderCircle className="spin" size={17} />{t("正在读取并创建")}</> : <><ArrowRight size={17} />{t("向右创建结构")}</>}</button>
          </div>
        </footer>
      </form>
      <details className="shared-ai-adapter-history" onToggle={event => { const open = event.currentTarget.open; setHistoryOpen(open); if (open) void loadHistory(); }}>
        <summary>{t("解析器与待适配记录")}</summary>
        <p>{t("成功生成的解析器和未完成的适配会保存在账号中，关闭窗口后仍可查看。")}</p>
        <button type="button" className="secondary-button" disabled={historyLoading} onClick={() => void loadHistory()}>{historyLoading ? t("正在读取") : t("刷新记录")}</button>
        {historyError && <p className="form-error" role="alert">{historyError}</p>}
        {history && <>
          <h3>{t("可复用解析器")}</h3>
          {!history.adapters.length && <p>{t("还没有生成解析器。内置平台和微信文本可直接导入。")}</p>}
          <ul>{history.adapters.map(adapter => <li key={adapter.id}>
            <details onToggle={event => { if (event.currentTarget.open) void loadCode(adapter.id); }}>
              <summary><span>{adapter.family}</span><small>{t("已复用 {0} 次", adapter.uses)}</small></summary>
              <p>{t("更新时间：{0}", adapter.updated_at)}</p>
              {codeLoading[adapter.id] && <p role="status">{t("正在读取解析代码")}</p>}
              {codeErrors[adapter.id] && <><p className="form-error" role="alert">{codeErrors[adapter.id]}</p><button type="button" className="secondary-button" onClick={() => void loadCode(adapter.id)}>{t("重试")}</button></>}
              {codes[adapter.id] && <>
                <button type="button" className="secondary-button" onClick={() => downloadCode(adapter.id)}><Download size={14} />{t("下载 JavaScript 代码")}</button>
                <p className="shared-ai-code-hash">SHA-256: {codes[adapter.id].code_hash}</p>
                <pre aria-label={t("解析代码")}><code>{codes[adapter.id].code}</code></pre>
              </>}
            </details>
          </li>)}</ul>
          <h3>{t("待适配与失败记录")}</h3>
          {!history.failures.length && <p>{t("没有待处理的记录。")}</p>}
          <ul>{history.failures.map(failure => <li key={failure.id}>
            <details><summary><span>{failure.source}</span><small>{sharedAiFailureStatus(failure.status)}</small></summary>
              <p>{sharedAiImportError(failure.reason)}</p>
              <p>{t("已尝试 {0} 次 · 更新时间：{1}", failure.attempts, failure.updated_at)}</p>
            </details>
          </li>)}</ul>
        </>}
      </details>
    </section>
  </div>;
}

function sharedAiImportError(message: string) {
  return ({
    shared_ai_source_invalid: t("请粘贴公开分享链接、带角色标记的对话或微信聊天记录"),
    shared_ai_source_unsupported: t("这个链接暂时无法直接导入，请粘贴对话文本"),
    shared_ai_fetch_failed: t("暂时无法读取这个 AI 分享页面，请稍后重试或粘贴对话文本"),
    shared_ai_fetch_timeout: t("读取 AI 分享页面超时，请重试或粘贴对话文本"),
    shared_ai_share_fetch_failed: t("暂时无法读取这个 AI 分享页面，请稍后重试或粘贴对话文本"),
    shared_ai_share_timeout: t("读取 AI 分享页面超时，请重试或粘贴对话文本"),
    shared_ai_share_access_denied: t("分享页面要求登录或暂时拒绝访问，请确认链接已公开，或粘贴对话文本"),
    shared_ai_share_unavailable: t("这个 AI 分享链接不存在、已失效或已取消公开"),
    shared_ai_content_too_large: t("分享内容过大，暂时无法导入"),
    shared_ai_source_too_large: t("分享内容过大，暂时无法导入"),
    shared_ai_conversation_not_found: t("没有识别到对话。AI 对话请保留角色标记；微信记录请保留发言人、完整日期时间和消息内容。"),
    shared_ai_conversation_empty: t("没有可导入的问答或聊天消息"),
    shared_ai_adaptation_unavailable: t("当前没有可用于适配的 AI 服务，链接已记录为待适配"),
    shared_ai_adapter_invalid: t("本次未能生成可用解析器，已保留失败记录；你也可以粘贴对话文本"),
    shared_ai_adapter_no_data: t("页面中没有可读取的对话数据，已记录为待适配；请尝试粘贴对话文本"),
    shared_ai_adaptation_disabled: t("这类页面还没有解析器，已记录为待适配；可开启 AI 适配后重试"),
    shared_ai_parser_missing: t("这类页面还没有可用解析器，等待适配"),
    shared_ai_parser_generated: t("已生成并保存解析器，同类页面可以直接复用"),
    shared_ai_parser_reused: t("已复用保存的解析器，本次解析未调用 AI。"),
    daily_quota_exceeded: t("今日 AI 额度已用完，请稍后重试"),
    api_unreachable: t("暂时无法连接服务器，请稍后重试")
  } as Record<string, string>)[message] || message;
}

function sharedAiFailureStatus(status: string) {
  return ({ pending: t("待适配"), failed: t("适配未完成"), resolved: t("已适配"), adapted: t("已适配"), generated: t("已适配"), blocked: t("暂时无法读取") } as Record<string, string>)[status] || status;
}
