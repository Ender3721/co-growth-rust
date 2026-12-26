import { t } from "./i18n";
import type { CardOrder } from "./cardSort";

export type LibraryFamily = "canvas" | "linked" | "cards";
export function libraryCategoryOptions(family: LibraryFamily) {
  return (family === "canvas"
    ? [["canvas", "综合"], ["content-canvas", "摘要"]]
    : family === "linked"
      ? [["linked-build", "搭建"], ["linked-conversation", "对话"], ["linked-document", "文档"]]
      : [["cards-knowledge", "内容"], ["cards-background", "个人"]]
  ).map(([value, label]) => ({ value, label: t(label) }));
}
export function LibraryCategorySelect<T extends string>({ family, value, onChange, all, includeAll, disabled }: {
  family: LibraryFamily; value: T; onChange: (value: T) => void; all?: boolean; includeAll?: boolean; disabled?: boolean;
}) {
  return <label className="card-view-selector library-category-selector"><span>{t("分类")}</span>
    <select aria-label={t("分类")} value={all ? "all" : value} disabled={disabled} onChange={event => onChange(event.target.value as T)}>
      {(all || includeAll) && <option value="all">{t("全部")}</option>}
      {libraryCategoryOptions(family).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}
const orders: [CardOrder, string][] = [
  ["original", "默认顺序"], ["created-desc", "创建时间：新到旧"], ["created-asc", "创建时间：旧到新"],
  ["updated-desc", "修改时间：新到旧"], ["updated-asc", "修改时间：旧到新"],
  ["length-desc", "正文长度：长到短"], ["length-asc", "正文长度：短到长"],
  ["title-asc", "标题：A–Z / 拼音"], ["title-desc", "标题：Z–A / 拼音"]
];
export function LibrarySortSelect({ value, onChange, label = "卡片排序", includeLength = true, disabled }: {
  value: CardOrder; onChange: (value: CardOrder) => void; label?: string; includeLength?: boolean; disabled?: boolean;
}) {
  return <label className="card-view-selector"><span>{t("排序")}</span><select aria-label={t(label)} value={value} disabled={disabled} onChange={event => onChange(event.target.value as CardOrder)}>
    {orders.filter(([key]) => includeLength || !key.startsWith("length")).map(([key, text]) => <option key={key} value={key}>{t(text)}</option>)}
  </select></label>;
}
