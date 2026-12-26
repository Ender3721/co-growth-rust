import { t } from "../../i18n";
import type { Answer } from "./contracts";
import { answerWithSourceIndex } from "@co-growth/contracts/question-sources";

const completeHtmlFence = /^```html[\t ]*\r?\n([\s\S]*?)\r?\n```[\t ]*$/gim;
function isCompleteHtmlDocument(value: string) {
  const source = value.trim();
  return source.length <= 80_000
    && /^<!doctype\s+html\b[^>]*>\s*(?:<!--[\s\S]*?-->\s*)*<html\b/i.test(source)
    && /<body\b/i.test(source)
    && /<\/body\s*>[\s\S]*<\/html\s*>\s*$/i.test(source);
}

/** Older/general model prompts may return a complete document in an ordinary
 * html fence. Promote only complete documents; snippets stay readable code. */
export function promoteCanvasHtmlFences(value: string) {
  return value.replace(completeHtmlFence, (block, source: string) => isCompleteHtmlDocument(source)
    ? `\`\`\`html-preview\n${source.trim()}\n\`\`\``
    : block);
}

export function explanationWithSources(result: { answer: string; expanded_explanation?: string; sources?: NonNullable<Answer["sources"]> }, htmlEmbedEnabled = true) {
  const sources=Array.isArray(result.sources)?result.sources:[];
  const answer=answerWithSourceIndex([result.answer,result.expanded_explanation],sources);
  return htmlEmbedEnabled ? promoteCanvasHtmlFences(answer) : answer;
}

export function partialStreamAnswer(error: unknown) {
  const partial = (error as { partialAnswer?: unknown } | null)?.partialAnswer;
  return typeof partial === "string" && partial ? t("{0}\n\n---\n\n以上为未完成的回答。\n\n", partial) : "";
}
