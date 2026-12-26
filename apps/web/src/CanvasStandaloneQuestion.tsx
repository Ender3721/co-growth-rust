import { ChatImageInput, useChatImages } from "./ChatImageInput";
import { defaultImageQuestion, type ChatImage } from "./chatImages";
import { t, useUiLanguage, intlLocale } from "./i18n";
import { useRef, useState, type FormEvent } from "react";
import { MessageCircleQuestion, Sparkles, X } from "lucide-react";

export function CanvasStandaloneQuestion({ onClose, onSubmit, context, contextError, disabled = false }: {
  context?: { title: string; text: string; images?:ChatImage[] }[];
  contextError?: string;
  disabled?: boolean;
  onClose: () => void;
  onSubmit: (question: string, images?: ChatImage[]) => void | Promise<void>;
}) {
  useUiLanguage();
  const [question, setQuestion] = useState("");
  const pictures = useChatImages();
  const submitting = useRef(false);
  const [checking, setChecking] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cleanQuestion = question.trim() || defaultImageQuestion(pictures.images);
    if (disabled || submitting.current || !cleanQuestion || pictures.isBusy()) return;
    submitting.current = true; setChecking(true);
    try { await onSubmit(cleanQuestion, pictures.images); }
    finally { submitting.current = false; setChecking(false); }
  }

  return <div className="confirm-backdrop" onMouseDown={onClose}>
    <section className="confirm-dialog canvas-standalone-question-dialog" role="dialog" aria-modal="true" aria-labelledby="canvas-standalone-question-title" onMouseDown={(event) => event.stopPropagation()}>
      <button className="dialog-close" type="button" onClick={onClose} aria-label={t("关闭")}><X size={18} /></button>
      <header className="standalone-question-heading">
        <div><span>ONE-SHOT Q&amp;A</span><h2 id="canvas-standalone-question-title">{context?.length ? "取已选上文对话" : t("生成独立问答卡")}</h2><p>{context?.length ? `使用已选的 ${context.length} 项上文回答，可在发送前返回调整。` : t("使用当前问题与已配置的参考资料回答，不自动读取画布其余内容或历史对话。")}</p></div>
        <MessageCircleQuestion size={30} aria-hidden="true" />
      </header>
      {context?.length ? <div className="selected-context-preview">{context.map((item,i)=><div key={i}><strong>{i+1}. {item.title}</strong><p>{item.text}</p>{item.images?.map((image,j)=><img key={j} src={image.data_url} alt={image.name} style={{maxWidth:160,maxHeight:100,objectFit:"contain"}}/>)}</div>)}<small>本次使用选取时的内容和图片；发送后不自动沿用。</small></div> : null}
      <form onSubmit={submit}>
        <label htmlFor="canvas-standalone-question-input">{t("你的问题")}</label>
        <textarea
          id="canvas-standalone-question-input"
          autoFocus
          rows={6}
          maxLength={context?.length ? 2000 : 4000}
          value={question}
          onPaste={pictures.onPaste}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={t("例如：初创公司应当怎样建立基础的公司治理制度？")}
        />
        <ChatImageInput composer={pictures} />
        <small>{question.length.toLocaleString(intlLocale())} {context?.length ? "/ 2,000 字 · Enter 生成，Shift + Enter 换行" : t("/ 4,000 字 · Enter 生成，Shift + Enter 换行")}</small>
        {contextError && <p role="alert" style={{ color: "var(--ink)" }}>{contextError}</p>}
        <footer><button className="secondary-button inline" type="button" onClick={onClose}>{t("取消")}</button><button className="primary-button inline" type="submit" disabled={disabled || checking || pictures.busy || (!question.trim() && !pictures.images.length)}><Sparkles size={16} />{t("生成问答卡")}</button></footer>
      </form>
    </section>
  </div>;
}
