import { api } from "./api";
import { t } from "./i18n";
import { readPdf } from "./readPdf";
import { reverseRagTypes } from "@co-growth/contracts/graph";
export { reverseRagTypes };
export type ReverseRagType = typeof reverseRagTypes[number];
export type ReverseRagItem = { receipt: string; content?:string; index: number; start: number; end: number; text: string; card_type: ReverseRagType; title: string; summary: string; tags: string[]; reason: string; ai_classified: boolean; algorithm_type: ReverseRagType; scores: Array<{ card_type: ReverseRagType; similarity: number }>; x: number; y: number };
export type ReverseRagResult = { analysis_id:string; input_kind:"file"|"text"; file_name: string; character_count: number; total_chunks: number; analyzed_chunks: number; ai_classified_count: number; warning: string; chunks: ReverseRagItem[]; tags: Array<{ tag: string; count: number }>; embedding: { model: string; dimension: number; projection: string; explained_variance: number } };
export function reverseRagTypeLabel(type: ReverseRagType) {
  const labels = { knowledge: t("知识卡"), engineering: t("工程卡"), experience: t("经历经验卡"), personality: t("性格倾向卡"), learning: t("学习倾向卡"), work_orientation: t("工作取向卡"), basic_info: t("基本信息卡"), speech_style: t("说话风格卡") };
  return labels[type];
}
export const reverseRagColors: Record<ReverseRagType, string> = { knowledge: "#2175bc", engineering: "#148573", experience: "#c87832", personality: "#8564b4", learning: "#3899a0", work_orientation: "#637545", basic_info: "#a66b82", speech_style: "#767aaf" };
const textExtensions = /\.(txt|md|markdown|csv|json|jsonl|yaml|yml|xml|html|htm|css|js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|hpp|sql|log|ini|toml|rs|go)$/i;
export const reverseRagAccept = ".pdf,.docx,.txt,.md,.markdown,.csv,.json,.jsonl,.yaml,.yml,.xml,.html,.htm,.css,.js,.ts,.tsx,.jsx,.py,.java,.c,.cpp,.h,.sql,.log,.ini,.toml,.rs,.go";
export async function extractReverseRagFile(file: File, signal: AbortSignal) {
  if (!file.size) throw new Error(t("文件为空，无法分析"));
  if (file.size > 20 * 1024 * 1024) throw new Error(t("单个文件不能超过 20 MB"));
  let text: string;
  if (/\.docx$/i.test(file.name)) {
    text = (await api<{ text: string }>("/file-reverse-rag/extract-docx", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file, signal })).text;
  } else if (/\.pdf$/i.test(file.name)) {
    text = await readPdf(file, signal, t);
  } else if (textExtensions.test(file.name)) {
    const buffer = await file.arrayBuffer();
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
    catch { text = new TextDecoder("gb18030", { fatal: true }).decode(buffer); }
    if (/\.html?$/i.test(file.name)) { const html = new DOMParser().parseFromString(text, "text/html"); html.querySelectorAll("script,style").forEach(node => node.remove()); text = html.body.textContent || ""; }
  } else throw new Error(t("请使用 PDF、DOCX 或常见文本文件"));
  text = text.replace(/\u0000/g, "").trim();
  if (!text) throw new Error(t("没有可提取的文本；扫描 PDF 需要先进行 OCR"));
  if (text.length > 400000) throw new Error(t("文件文本超过 40 万字符，请拆分后分析"));
  return text;
}

export type ReverseRagFeedback = { feedback_id:string;card_id:string;created_at:string;input_kind:string;original_type:ReverseRagType;algorithm_type:ReverseRagType;final_type:ReverseRagType;was_modified:boolean;classification_changed:boolean;changed_fields:string[];original:{model_effective:string;algorithm_version:string};final:{title:string} };
