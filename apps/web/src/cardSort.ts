import { fromMarkdown } from "mdast-util-from-markdown";
import type { Card } from "./types";
import { sortCardsByTime, type CardTimeOrder } from "./cardTime";

export type CardOrder = CardTimeOrder | "length-asc" | "length-desc" | "title-asc" | "title-desc";
type SortableCard = Pick<Card, "collected_at" | "updated_at" | "title" | "content" | "ai_answer">;
type TextNode = { type: string; value?: string; children?: TextNode[] };
const titleOrder = new Intl.Collator("zh-CN-u-co-pinyin", { sensitivity: "base", numeric: true });
const lengths = new WeakMap<SortableCard, { body: string; length: number }>();

export function cardBodyLength(card: SortableCard): number {
  const body = card.content || card.ai_answer || "";
  const cached = lengths.get(card);
  if (cached?.body === body) return cached.length;
  const pending: TextNode[] = [fromMarkdown(body)];
  let length = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (["text", "inlineCode", "code"].includes(node.type)) {
      length += Array.from((node.value || "").replace(/\s/gu, "")).length;
    }
    if (node.children) pending.push(...node.children);
  }
  lengths.set(card, { body, length });
  return length;
}

export function sortLibraryCards<T extends SortableCard>(cards: T[], order: CardOrder): T[] {
  if (order === "length-asc" || order === "length-desc") {
    const values = new Map(cards.map(card => [card, cardBodyLength(card)]));
    const direction = order === "length-asc" ? 1 : -1;
    return [...cards].sort((a, b) => (values.get(a)! - values.get(b)!) * direction);
  }
  if (order === "title-asc" || order === "title-desc") {
    const direction = order === "title-asc" ? 1 : -1;
    return [...cards].sort((a, b) => {
      const left = a.title?.trim() || "", right = b.title?.trim() || "";
      if (!left) return right ? 1 : 0;
      if (!right) return -1;
      return titleOrder.compare(left, right) * direction;
    });
  }
  return sortCardsByTime(cards, order);
}
