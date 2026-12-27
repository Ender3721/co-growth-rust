import type { LinkedGraphNode, LinkedGraphEdge, LinkedGraphViewState } from "../linked-data";
import type { linkedGraphTree } from "../linked-layout";
import type { LinkedActions } from "../linked-actions";
import { UI } from "../presentation";
import { t, useUiLanguage } from "../../i18n";
import { reverseRagTypes, reverseRagTypeLabel, type ReverseRagType } from "../../fileReverseRag";

export type GraphEditorProps = {
  actions?: LinkedActions;
  arrange?: typeof linkedGraphTree | null;
  nodes: LinkedGraphNode[]; edges: LinkedGraphEdge[]; selected: string;
  onSelect: (id: string) => void; onChange: (nodes: LinkedGraphNode[], edges: LinkedGraphEdge[]) => void;
  onError: (text: string) => void; disabled: boolean; reading?: boolean; extraFields?: React.ReactNode;
  initialView?: LinkedGraphViewState; onViewChange?: (view: LinkedGraphViewState) => void;
  shortcutRoot?: React.RefObject<HTMLElement | null>;
};

export function NodeFields({node:selectedNode, disabled, updateNode}:{
  node:LinkedGraphNode; disabled:boolean; updateNode:(patch:Partial<LinkedGraphNode>)=>void;
}) {
  useUiLanguage();
  const locked = !!selectedNode.card_id;
  return <>
    {locked&&<p className="linked-graph-note">{t("收藏卡片请到卡片库编辑。")}</p>}
    <label>{t("卡片类别")}<select aria-label={t("卡片类别")} value={selectedNode.card_type} disabled={disabled||locked} onChange={event=>updateNode({card_type:event.target.value as ReverseRagType})}>{reverseRagTypes.map(type=><option key={type} value={type}>{reverseRagTypeLabel(type)}</option>)}</select></label>
    <label>{t("卡片标题")}<input aria-label={t("卡片标题")} value={selectedNode.title} disabled={disabled||locked} onChange={event=>updateNode({title:event.target.value})}/></label>
    {selectedNode.title.length > 240 && <UI.Note role="status">{t("卡片标题较长，仍可保存；建议将详细内容放入正文，方便浏览。")}</UI.Note>}
    <label>{t("卡片摘要")}<textarea aria-label={t("卡片摘要")} value={selectedNode.summary} maxLength={12000} rows={3} disabled={disabled||locked} onChange={event=>updateNode({summary:event.target.value})}/></label>
    <label>{t("标签（逗号分隔）")}<input aria-label={t("标签（逗号分隔）")} key={selectedNode.id+":"+locked} defaultValue={selectedNode.tags.join(", ")} disabled={disabled||locked} onBlur={event=>{
      const tags = [...new Set(event.target.value.split(/[,，]/).map(tag=>tag.trim().slice(0,80)).filter(Boolean))].slice(0,32);
      if (tags.length!==selectedNode.tags.length || tags.some((tag,i)=>tag!==selectedNode.tags[i])) updateNode({tags});
    }}/></label>
    <label>{t("卡片正文")}<textarea aria-label={t("卡片正文")} value={selectedNode.content} maxLength={100000} rows={8} disabled={disabled||locked} onChange={event=>updateNode({content:event.target.value})}/></label>
  </>;
}
