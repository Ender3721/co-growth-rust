import type { Card } from "./types";

export type CardTimeOrder = "original" | "created-desc" | "created-asc" | "updated-desc" | "updated-asc";
export function cardTimestamp(value?: string | null): number | null {
  if (!value?.trim()) return null;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? stamp : null;
}

export function sortCardsByTime<T extends Pick<Card, "collected_at" | "updated_at">>(cards: T[], order: CardTimeOrder): T[] {
  if (order === "original") return cards;
  // The cards API exposes knowledge_cards.created_at as collected_at.
  const field = order.startsWith("created") ? "collected_at" : "updated_at";
  const direction = order.endsWith("asc") ? 1 : -1;
  return [...cards].sort((a, b) => {
    const left = cardTimestamp(a[field]), right = cardTimestamp(b[field]);
    // Missing/invalid timestamps stay last in either direction; ties retain server order.
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return (left - right) * direction;
  });
}
