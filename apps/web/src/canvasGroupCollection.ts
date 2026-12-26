import { canvasCard, partitionGraph } from "./features/graph-structure";
import type { CanvasEdge } from "./types";
import type { CanvasConnectedGroup } from "./canvasConnectedGroups";
import { t } from "./i18n";

/** The existing build-graph format preserves card text, attachments and edges; canvas annotations stay on the canvas. */
export function canvasGroupCollectionPayload(group: CanvasConnectedGroup, edges: CanvasEdge[], canvasId: string, title: string, teamId?: string) {
  if (group.cards.length > 100) throw new Error(t("搭建联图最多支持 100 张卡片，请先拆分连通图。"));
  const ids = new Set(group.cards.map(node => node.id));
  const links = edges.filter(edge => edge.role!=="relation" && ids.has(edge.source) && ids.has(edge.target)).sort((a, b) => a.id.localeCompare(b.id));
  if (links.length > 200) throw new Error(t("搭建联图最多支持 200 条连线，请先减少连线。"));
  const {invalid} = partitionGraph(group.cards, links);
  if (invalid === "self_edge" || invalid === "duplicate_edge") throw new Error(t("搭建联图暂不支持自连线或同一对卡片间的多条连线。"));
  for (const edge of links) {
    if (edge.label.length > 240) throw new Error(t("联图连线名称最多 240 字，请缩短后重试。"));
  }
  const nodes = group.cards.map(node => {
    const title = node.title.trim() || t("未命名卡片");
    // Keep the original field order for retries. A viewer's collection-status
    // mapping is private and must not add a new reference to a shared graph.
    const card = canvasCard(node);
    return { id: card.id, card_id: card.card_id, title, content: card.content, media: card.media ?? [],
      summary: card.summary, tags: [], card_type: "knowledge" as const, x: card.x, y: card.y };
  });
  if (invalid) throw new Error(t("组内卡片通过图形或标注间接连接，请先直接连接卡片后再收藏。"));
  const payload = { title: title.slice(0, 240).replace(/[\uD800-\uDBFF]$/, ""), kind: "build" as const, team_id: teamId, nodes, edges: links,
    source: { type: "canvas_connected_group", canvas_id: canvasId, node_ids: nodes.map(node => node.id), ...(title.length > 240 ? { canvas_group_title: title } : {}) }, classification_feedback: {} };
  if (new TextEncoder().encode(JSON.stringify({ ...payload, nodes: nodes.map(({media, ...node}) => node) })).length > 2499000 || new TextEncoder().encode(JSON.stringify(payload)).length > 60 * 1024 * 1024) throw new Error(t("连通图内容超过搭建联图容量，请先拆分后再收藏。"));
  return payload;
}

const requests = new Map<string, { signature: string; requestId: string }>();
/** Keep the server's idempotency key across a lost response, retry or reload. */
export async function canvasGroupCreationRequest(payload: ReturnType<typeof canvasGroupCollectionPayload>, token: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([token, payload]));
  const signature = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(value => value.toString(16).padStart(2, "0")).join("");
  const key = `cg.canvas.group-collection:${payload.source.canvas_id}:${payload.source.node_ids[0]}`;
  let previous = requests.get(key);
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved?.signature === signature && /^[0-9a-f-]{36}$/i.test(saved.requestId)) previous = saved;
  } catch { /* In-memory retries still reuse their request. */ }
  const record = previous?.signature === signature ? previous : { signature, requestId: crypto.randomUUID() };
  requests.set(key, record);
  try { localStorage.setItem(key, JSON.stringify(record)); } catch { /* Storage may be disabled. */ }
  return { ...payload, source: { ...payload.source, creation_request_id: record.requestId } };
}
