import { t, useUiLanguage } from "./i18n";
import { useState } from "react";
import "./sketch.css";
import "./attachments.css";
import type { CanvasMedia } from "./types";
import { AttachmentLink } from "./AttachmentLink";
import { attachmentMarkdown } from "./attachments";
import { AttachmentPreviews } from "./AttachmentPreviews";
export { attachmentBlob } from "./attachments";

export function CardMedia({ media = [], readOnly = true, onRemove, onInsert, previewImages = false, content = "" }: {
  media?: CanvasMedia[]; readOnly?: boolean; onRemove?: (id: string) => void; onInsert?: (item: CanvasMedia) => void;
  previewImages?: boolean; content?: string;
}) {
  useUiLanguage();
  const [copyState, setCopyState] = useState<{ id: string; copied: boolean; text: string } | null>(null);
  async function copyReference(item: CanvasMedia) {
    const text = attachmentMarkdown(item);
    try {
      await navigator.clipboard.writeText(text);
      setCopyState({ id: item.id, copied: true, text });
    } catch {
      setCopyState({ id: item.id, copied: false, text });
    }
  }
  media = media.filter(item => !item.canvasObject && !item.canvasAnnotations && !item.canvasPresentation);
  if (!media.length) return null;
  return <div className="node-media-list nodrag nopan nowheel" aria-label={t("关联附件")} onPointerDown={event => event.stopPropagation()}>
    {media.map(item => <div className="attachment-entry" key={item.id}>
      <AttachmentPreviews media={[item]} content={content} images={previewImages}/>
      <div className="media-chip-row">
        <AttachmentLink item={item} />
        {!readOnly && <div className="attachment-actions">
          <button type="button" title={onInsert ? t("直接插入正文光标处；未编辑时追加到末尾") : t("复制引用后，粘贴到卡片正文的任意位置")} onMouseDown={event => event.preventDefault()} onClick={() => onInsert ? onInsert(item) : void copyReference(item)}>{t("嵌入到卡片文本")}</button>
          {onRemove && <button type="button" className="media-remove-button danger" onClick={() => onRemove(item.id)}>{t("删除")}</button>}
        </div>}
      </div>
      {copyState?.id === item.id && <div className="attachment-copy-feedback">
        <span role="status">{copyState.copied ? t("已复制引用，编辑正文后粘贴到需要的位置，再预览或锁定查看。") : t("未能自动复制，请选中下方引用并复制，再粘贴到正文。")}</span>
        <input aria-label={t("附件正文引用")} readOnly value={copyState.text} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
      </div>}
    </div>)}
  </div>;
}
