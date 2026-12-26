import { ChatImageInput, useChatImages } from "./ChatImageInput";
import { defaultImageQuestion, type ChatImage } from "./chatImages";
import { t, useUiLanguage, intlLocale } from "./i18n";
import { useState } from "react";
import { Check, Clipboard, GitBranch, MessageSquareText, X } from "lucide-react";
import { conversationAsText, conversationMessages, type ReconstructedConversation } from "./canvasConversation";
import { MarkdownContent } from "./MarkdownContent";

export function CanvasConversationDialog({ canvasTitle, conversation, onClose, onAsk, direct=false }: {
  canvasTitle: string;
  direct?: boolean;
  conversation: ReconstructedConversation;
  onClose: () => void;
  onAsk?: (question:string,images?:ChatImage[])=>Promise<boolean>;
}) {
  useUiLanguage();
  const [expanded,setExpanded]=useState(!direct);
  const [copied, setCopied] = useState(false);
  const [question,setQuestion]=useState(""),[asking,setAsking]=useState(false);
  const pictures = useChatImages({ disabled: asking });
  const speakers = new Set(conversation.turns.flatMap(turn => turn.speaker ? [turn.speaker.speaker] : []));
  const transcript = speakers.size > 0 && conversation.turns.every(turn => turn.speaker);

  async function copyConversation() {
    await navigator.clipboard.writeText(conversationAsText(conversation));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return <div className="confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="confirm-dialog canvas-conversation-dialog" role="dialog" aria-modal="true" aria-labelledby="canvas-conversation-title">
      <button className="dialog-close" onClick={onClose} aria-label={t("关闭还原对话")}><X size={17} /></button>
      <header>
        <span><MessageSquareText size={13} /> CANVAS TO CONVERSATION</span>
        <h2 id="canvas-conversation-title">{t(direct?"选中卡片提问 ·":"还原对话 ·")}{canvasTitle}</h2>
        <p>{t("历史只带入选中的对话。询问最新信息或要求核实时，也会检索网页。")}</p>
      </header>
      <div className="canvas-conversation-summary">
        {transcript ? <><span>{t("{0} 条发言", conversation.turns.length)}</span><span>{t("{0} 位发言人", speakers.size)}</span></> : <>
        <span>{conversation.selectedCount} {t("张卡片")}</span>
        <span>{conversation.parentFieldCount} {t("个显式父子关系")}</span>
        <span>{conversation.edgeRelationCount} {t("条关系线推断")}</span>
        {conversation.branchCount > 0 && <span><GitBranch size={13} />{conversation.branchCount} {t("处分支按时间展开")}</span>}</>}
      </div>
      {direct&&<button className="secondary-button inline" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{t(expanded?"收起所选上文":"查看所选上文")}</button>}
      {expanded&&<ol className="canvas-conversation-turns">
        {conversation.turns.map((turn, index) => <li key={turn.id}>
          {!turn.speaker && <div className="canvas-conversation-order"><i>{index + 1}</i><span>{turn.basis === "parent" ? t("父子关系") : turn.basis === "edge" ? t("关系：{0}", turn.relationLabel) : t("画布位置")}</span>{turn.createdAt && <time>{formatConversationTime(turn.createdAt)}</time>}</div>}
          {conversationMessages(turn).map((message, position) => <section key={position} className={message.side ? "canvas-conversation-message" : "canvas-conversation-content"} data-side={message.side}>
            {message.name && <header><strong>{message.name}</strong>{message.timestamp && <time>{message.timestamp}</time>}</header>}
            {message.plain ? <div className="conversation-verbatim">{message.text}</div> : <MarkdownContent content={message.text}/>}
            {message.images?.map((image, index) => <figure className="canvas-conversation-image" key={index}><img src={image.data_url} alt={image.name}/><figcaption>{image.name}</figcaption></figure>)}
          </section>)}
        </li>)}
      </ol>}
      <footer>
        {onAsk&&<form className="canvas-conversation-ask" onSubmit={async event=>{event.preventDefault();const text=question.trim()||defaultImageQuestion(pictures.images);if(asking||pictures.isBusy()||!text)return;setAsking(true);try{if(await onAsk(text,pictures.images)){setQuestion("");pictures.clear();}}finally{setAsking(false);}}}>
          <label>{t("基于所选对话提问")}<textarea autoFocus={direct} rows={2} maxLength={2000} value={question} onPaste={pictures.onPaste} onChange={event=>setQuestion(event.target.value)} disabled={asking} /></label>
          <ChatImageInput composer={pictures} disabled={asking} />
          <button type="submit" className="primary-button" disabled={asking||pictures.busy||(!question.trim()&&!pictures.images.length)}>{t("继续提问")}</button>
        </form>}
        <button className="secondary-button" onClick={onClose}>{t("关闭")}</button>
        <button className="primary-button" onClick={() => void copyConversation()}>{copied ? <><Check size={16} />{t("已复制")}</> : <><Clipboard size={16} />{t("复制对话")}</>}</button>
      </footer>
    </section>
  </div>;
}

function formatConversationTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(intlLocale(), { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
