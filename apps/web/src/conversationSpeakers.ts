import type { ShareImportResponse } from "@co-growth/contracts/share-import";
import { t } from "./i18n";

export type SpeakerMessage = NonNullable<ShareImportResponse["messages"]>[number];
export type SpeakerSide = "left" | "right";
export type MessageAttribution = Pick<SpeakerMessage, "speaker" | "timestamp"> & { side: SpeakerSide };
export type SpeakerFields = { speaker?: string; content?: string; names?: string };
export type ParsedTranscript = {
  messages: SpeakerMessage[];
  format: "dated" | "named" | "json";
  fields?: { keys: string[]; speaker: string; content: string };
  error?: string;
};

const humanRole = /^(?:用户|我|提问|问|user|human|me)$/i;
const modelRole = /^(?:AI|助手|助理|回答|答|assistant|bot|模型|大模型|ChatGPT|Codex|Claude|Gemini|DeepSeek|Kimi|豆包|千问|元宝|WorkBuddy|GPT(?:[- ].*)?)$/i;

export function defaultSpeakerSides(names: string[]) {
  const self = names.find(name => humanRole.test(name)) ?? names.find(name => !modelRole.test(name));
  return new Map(names.map(name => [name, name === self ? "right" as const : "left" as const]));
}

// A dated header is strong enough to recognize even when pasted turns share a line.
// Undated names only start a turn at the beginning of a line.
const date = String.raw`(?:(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}|\d{4}年\d{1,2}月\d{1,2}日)[ \t]+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?`;
const onlyDate = new RegExp(`^${date}$`);
const datedStart = new RegExp(`^[ \\t]*([^:：\\n]{1,240}?)(?:[ \\t]*[:：][ \\t]*|[ \\t]+)(${date})(?=\\s|$)`);
const datedInline = new RegExp(`[ \\t]([^\\s:：]{1,240})[：:][ \\t]*(${date})(?=\\s|$)`, "gu");
const nameStart = /^[ \t]*([^\s:：][^:：\n]{0,239}?)[ \t]*[:：](?!\/\/)/u;

function parseText(source: string, names: string): ParsedTranscript {
  const lines = source.replace(/^(?:微信聊天记录|聊天记录)[：:]?[ \t]*\n\s*/, "").split("\n");
  const dated = datedStart.test(lines[0]) || onlyDate.test(lines[1]?.trim() ?? "");
  const format = dated ? "dated" : "named";
  const allowed = new Set(names.split(/[,，、\n]/).map(name => name.trim()).filter(Boolean));
  const accepts = (speaker: string) => !allowed.size || allowed.has(speaker.trim());
  const messages: SpeakerMessage[] = [];
  let speaker = "", timestamp = "", body: string[] = [], fence = "";
  function flush() {
    if (speaker) messages.push({ speaker, timestamp, content: body.join("\n").trim() });
  }
  function start(name: string, time = "") {
    flush();
    speaker = name.trim(); timestamp = time; body = [];
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index], trimmed = line.trim();
    const marker = /^`{3,}|^~{3,}/.exec(trimmed)?.[0];
    if (fence || marker) {
      if (!speaker) return { format, messages: [], error: t("未识别到第一条发言，请检查姓名和分隔符。") };
      body.push(line);
      if (!fence) fence = marker!;
      else if (trimmed.startsWith(fence) && marker === trimmed) fence = "";
      continue;
    }
    const next = lines[index + 1]?.trim() ?? "";
    if (dated && trimmed && trimmed.length <= 240 && onlyDate.test(next) && accepts(trimmed)) {
      start(trimmed, next); index++; continue;
    }
    const header = (dated ? datedStart : nameStart).exec(line);
    let offset = 0;
    if (header && accepts(header[1])) {
      start(header[1], header[2]);
      offset = header[0].length;
    } else if (!speaker) {
      return { format, messages: [], error: t("未识别到第一条发言，请检查姓名和分隔符。") };
    }
    if (dated) {
      datedInline.lastIndex = offset;
      for (let match = datedInline.exec(line); match; match = datedInline.exec(line)) {
        if (!accepts(match[1])) continue;
        body.push(line.slice(offset, match.index));
        start(match[1], match[2]);
        offset = datedInline.lastIndex;
      }
    }
    body.push(line.slice(offset));
  }
  flush();
  const empty = messages.findIndex(message => !message.content);
  return empty >= 0 ? { format, messages: [], error: t("第 {0} 条发言缺少正文。", empty + 1) } : { format, messages };
}

function parseRows(value: unknown, options: SpeakerFields): ParsedTranscript {
  const format = "json" as const;
  const rows = Array.isArray(value) ? value : (value as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(rows) || !rows.length) return { format, messages: [], error: t("请粘贴消息数组，或带 messages 数组的 JSON。") };
  const keys = [...new Set(rows.flatMap(row => row && typeof row === "object" ? Object.keys(row) : []))];
  const pick = (requested: string | undefined, defaults: string[]) => requested && keys.includes(requested) ? requested : defaults.find(key => keys.includes(key)) ?? "";
  const speaker = pick(options.speaker, ["speaker", "sender", "author", "name", "role", "发言人", "姓名"]);
  const content = pick(options.content, ["content", "text", "message", "body", "正文", "内容"]);
  const time = pick(undefined, ["timestamp", "time", "时间"]);
  const fields = { keys, speaker, content };
  if (!speaker || !content || speaker === content) return { format, fields, messages: [], error: t("请选择不同的发言人字段和正文字段。") };
  const messages: SpeakerMessage[] = [];
  for (const row of rows) {
    if (typeof row?.[speaker] !== "string" || !row[speaker].trim() || row[speaker].trim().length > 240 ||
      typeof row[content] !== "string" || !row[content].trim()) {
      return { format, fields, messages: [], error: t("第 {0} 条消息需要有效的发言人和正文。", messages.length + 1) };
    }
    const timestamp = time && typeof row[time] === "string" ? row[time].trim() : "";
    if (timestamp.length > 80) return { format, fields, messages: [], error: t("第 {0} 条消息的时间字段过长。", messages.length + 1) };
    messages.push({ speaker: row[speaker].trim(), content: row[content], timestamp });
  }
  return { format, fields, messages };
}

export function parseSpeakerTranscript(input: string, options: SpeakerFields = {}): ParsedTranscript {
  const source = input.trim().replace(/\r\n?|\u2028|\u2029/g, "\n");
  if (!source) return { format: "named", messages: [] };
  if (/^(?:\[\s*[\] {]|\{\s*")/.test(source)) {
    try { return parseRows(JSON.parse(source), options); }
    catch { return { format: "json", messages: [], error: t("JSON 格式有误，请检查括号、引号和逗号。") }; }
  }
  return parseText(source, options.names ?? "");
}

export function isNamedChat(parsed: ParsedTranscript, speakers: string[]) {
  if (parsed.format !== "named") return true;
  // Existing marked AI transcripts can include Markdown headings and colon-prefixed body lines.
  const labels = speakers.map(name => name.replace(/^#{1,6}\s*/, ""));
  const nativeUser = labels.some(name => /^(user|human|用户|提问|问)$/i.test(name));
  const nativeAssistant = labels.some(name => /^(assistant|ai|助手|元宝|chatgpt|claude|gemini|deepseek|豆包|kimi|workbuddy)$/i.test(name));
  return speakers.length > 1 && !(nativeUser && nativeAssistant);
}
