import { nextNoticeOrder } from "./noticeOrder";
import { t } from "./i18n";

export type CacheUsage = {
  status: "reported" | "partial" | "unavailable" | "not_used";
  prompt_tokens: number | null;
  prompt_cache_hit_tokens: number | null;
  prompt_cache_miss_tokens: number | null;
  completion_tokens: number | null;
  hit_rate: number | null;
  model_requests: number;
  reported_requests: number;
};
export type GenerationNotice = { id: number; path: string; state: "pending" | "done" | "failed"; usage?: CacheUsage };
let notices: GenerationNotice[] = [];
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
export const subscribeGenerationCache = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getGenerationNotices = () => notices;
const notify = () => listeners.forEach(listener => listener());
export function dismissGenerationNotice(id: number) {
  clearTimeout(timers.get(id)); timers.delete(id);
  notices = notices.filter(item => item.id !== id); notify();
}
export function clearGenerationNotices() {
  timers.forEach(clearTimeout); timers.clear(); notices = []; notify();
}
export function generationLabel(path: string) {
  switch (path) {
    case "/explain": return t("划词解释");
    case "/follow-up": return t("追问");
    case "/card-creation-conversation": return t("创建卡片");
    case "/background-card-conversation": return t("背景卡对话");
    case "/canvas-conversation-question": return t("对话提问");
    case "/canvas-standalone-question": return t("画布提问");
    case "/canvas-html": return t("HTML 展示");
    case "/background-cards/speech-style/from-canvases": return t("表达风格分析");
    case "/background-injection": return t("背景注入");
    case "/debug/background-injection": return t("注入调试");
    case "/knowledge-qa": return t("知我问答");
    case "/study/reviews": return t("学习评估");
    case "/canvases/from-page": return t("网页摘要");
    default: return "";
  }
}
export function cacheUsageText(usage?: CacheUsage) {
  if (usage?.status === "not_used") return t("本次未调用模型");
  if (usage?.status === "partial") return t("缓存统计不完整");
  const total = usage?.prompt_tokens, hit = usage?.prompt_cache_hit_tokens;
  if (usage?.status !== "reported" || typeof total !== "number" || !Number.isFinite(total) || total <= 0
    || typeof hit !== "number" || !Number.isFinite(hit) || hit < 0 || hit > total) return t("未返回缓存统计");
  return t("缓存命中率 {0}%", (hit / total * 100).toFixed(1));
}
export async function trackGeneration<T>(path: string, method: string, run: () => Promise<T>): Promise<T> {
  const cleanPath = path.split("?")[0].replace(/\/$/, "");
  if (method.toUpperCase() !== "POST" || !generationLabel(cleanPath)) return run();
  const id = nextNoticeOrder();
  notices = [...notices, { id, path: cleanPath, state: "pending" }]; notify();
  const finish = (state: "done" | "failed", usage?: CacheUsage) => {
    if (!notices.some(item => item.id === id)) return;
    notices = notices.map(item => item.id === id ? { ...item, state, usage } : item); notify();
    timers.set(id, setTimeout(() => dismissGenerationNotice(id), 20000));
  };
  try {
    const value = await run();
    finish("done", (value as { cache_usage?: CacheUsage } | null)?.cache_usage);
    return value;
  } catch (error) { finish("failed"); throw error; }
}
