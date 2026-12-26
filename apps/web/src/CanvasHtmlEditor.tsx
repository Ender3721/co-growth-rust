import { useEffect, useMemo, useState } from "react";
import { CanvasHtmlPreview } from "./CanvasHtmlPreview";
import { CANVAS_HTML_MAX_SOURCE_LENGTH, canvasHtmlSourceError, readCanvasHtmlBlock } from "./canvasHtml";
import { t, useUiLanguage } from "./i18n";

export type CanvasHtmlEditorProps = {
  title: string;
  content: string;
  canGenerate: boolean;
  generating: boolean;
  onGenerate: (instruction: string) => Promise<boolean>;
  onStop: () => void;
  onSave: (source: string) => void;
  onRemove: () => void;
};

export function CanvasHtmlEditor({ title, content, canGenerate, generating, onGenerate, onStop, onSave, onRemove }: CanvasHtmlEditorProps) {
  useUiLanguage();
  const savedSource = useMemo(() => readCanvasHtmlBlock(content)?.source || "", [content]);
  const [source, setSource] = useState(savedSource), [instruction, setInstruction] = useState(""), [error, setError] = useState("");
  useEffect(() => { setSource(savedSource); setError(""); }, [savedSource]);
  const sourceError = source ? canvasHtmlSourceError(source) : "HTML 源码不能为空";
  const changed = source !== savedSource;

  async function generate() {
    if (!canGenerate || generating || changed) return;
    setError("");
    const request = instruction.trim() || `用清晰、直观的可视化方式解释“${title || "这张卡片"}”的核心概念。`;
    try {
      const completed = await onGenerate(request);
      if (!completed && !generating) setError(t("HTML 展示尚未生成，请重试。"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("HTML 展示生成失败")); }
  }

  function save() {
    if (generating) return;
    const invalid = canvasHtmlSourceError(source);
    if (invalid) { setError(invalid); return; }
    onSave(source); setError("");
  }

  return <div className="canvas-html-editor nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()}>
    <div className="canvas-html-generator">
      <label htmlFor="canvas-html-instruction">{t("希望 AI 如何展示这个概念")}</label>
      <textarea id="canvas-html-instruction" value={instruction} maxLength={2000} disabled={!canGenerate || generating}
        onChange={event => setInstruction(event.target.value)} placeholder={t("例如：用时间轴、对比图或流程图解释，突出关键关系")}/>
      <div className="canvas-html-editor-actions">
        {generating ? <button type="button" className="danger" onClick={onStop}>{t("停止生成")}</button>
          : <button type="button" disabled={!canGenerate || changed} onClick={() => void generate()}>{savedSource ? t("重新生成 HTML 展示") : t("AI 生成 HTML 展示")}</button>}
        {changed && <span className="canvas-html-editor-hint">{t("请先保存源码，再让 AI 重新生成。")}</span>}
      </div>
    </div>
    <div className="canvas-html-source-header">
      <strong>{t("HTML 源码")}</strong><span>{source.length.toLocaleString()} / {CANVAS_HTML_MAX_SOURCE_LENGTH.toLocaleString()}</span>
    </div>
    <textarea className="canvas-html-source" aria-label={t("HTML 源码")} spellCheck={false} value={source} maxLength={CANVAS_HTML_MAX_SOURCE_LENGTH + 1} disabled={generating}
      onChange={event => { setSource(event.target.value); setError(""); }} placeholder={t("可粘贴自包含的 HTML、CSS 与内联 SVG；脚本和外部资源不会执行。")}/>
    <div className="canvas-html-editor-actions">
      <button type="button" disabled={generating || !changed || Boolean(sourceError)} onClick={save}>{savedSource ? t("保存源码修改") : t("保存到卡片")}</button>
      {savedSource && <button type="button" className="danger" disabled={generating} onClick={onRemove}>{t("移除 HTML 展示")}</button>}
      {sourceError && source && <span className="canvas-html-editor-hint">{sourceError}</span>}
    </div>
    {error && <p className="canvas-html-editor-error" role="alert">{error}</p>}
    <div className="canvas-html-editor-preview"><strong>{t("隔离预览")}</strong>
      {source.trim() ? <CanvasHtmlPreview source={source} title={`${title || t("卡片")} · ${t("HTML 展示")}`} size="editor"/>
        : <p className="canvas-html-editor-empty">{t("生成或粘贴 HTML 后会在这里预览。")}</p>}
    </div>
  </div>;
}
