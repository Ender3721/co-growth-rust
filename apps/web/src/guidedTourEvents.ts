export type GuideEvent = { type: "canvas-written" | "node-added" | "trace-submitted" | "created" | "imported" | "saved" | "collected" | "closed" | "study-enabled" | "background-method-opened" | "questionnaire-opened" | "questionnaire-saved" | "packs-viewed" | "cards-list-viewed" | "pack-dialog-opened" | "pack-created" | "card-packed" | "knowledge-answered"; canvasId?: string; nodeId?: string; cardId?: string };
export const GUIDE_EVENT = "cg-guided-action";
// Only successful real operations emit these events. The guide never writes data.
export function reportGuideAction(detail: GuideEvent) { window.dispatchEvent(new CustomEvent<GuideEvent>(GUIDE_EVENT, { detail })); }
