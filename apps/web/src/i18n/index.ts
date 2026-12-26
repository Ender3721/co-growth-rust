import { useSyncExternalStore } from "react";
import english from "./en.json";
export type UiLanguage = "zh-CN" | "en";
export type UiLanguagePreference = UiLanguage | "auto";
const key = "cg.ui-language";
const listeners = new Set<() => void>();
const normalize = (value: string | null): UiLanguagePreference => value === "en" || value === "zh-CN" ? value : "auto";
/** Choose the first supported language in the browser's ordered preference list. */
export function negotiateUiLanguage(languages: readonly string[]): UiLanguage {
  for (const language of languages) {
    const primary = language.trim().toLowerCase().split(/[-_]/)[0];
    if (primary === "en") return "en";
    if (primary === "zh") return "zh-CN";
  }
  return "zh-CN";
}
function browserLanguage(): UiLanguage {
  if (typeof navigator === "undefined") return "zh-CN";
  return negotiateUiLanguage(navigator.languages?.length ? navigator.languages : [navigator.language || ""]);
}
let preference: UiLanguagePreference = "auto";
try { preference = normalize(localStorage.getItem(key)); } catch { /* Auto detection also works without storage. */ }
let language: UiLanguage = preference === "auto" ? browserLanguage() : preference;
const translations = english as Record<string, string>;
export function getUiLanguage() { return language; }
export function getUiLanguagePreference() { return preference; }
export function intlLocale() { return language === "en" ? "en-US" : "zh-CN"; }
function updateDocument() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = language;
  document.documentElement.dataset.uiLanguage = language;
  document.title = t("共进智能：导图工作台");
}
updateDocument();
function applyPreference(next: UiLanguagePreference) {
  const resolved = next === "auto" ? browserLanguage() : next;
  if (next === preference && resolved === language) return;
  preference = next; language = resolved;
  updateDocument(); listeners.forEach(listener => listener());
}
export function setUiLanguage(next: UiLanguagePreference) {
  // Persist explicit choices even when they match the current automatic language.
  try { localStorage.setItem(key, next); } catch { /* Continue in memory. */ }
  applyPreference(next);
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (event.key !== key && event.key !== null) return;
    try { if (event.storageArea && event.storageArea !== localStorage) return; } catch { return; }
    applyPreference(normalize(event.newValue));
  });
  window.addEventListener("languagechange", () => { if (preference === "auto") applyPreference("auto"); });
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useUiLanguage() { return useSyncExternalStore(subscribe, getUiLanguage, () => "zh-CN" as UiLanguage); }
export function useUiLanguagePreference() { return useSyncExternalStore(subscribe, getUiLanguagePreference, () => "auto" as UiLanguagePreference); }
/** Static UI messages only. Never pass user-authored card text through this helper. */
export function t(message: string, ...values: unknown[]): string {
  const text = language === "en" ? translations[message] ?? message : message;
  return text.replace(/\{(\d+)\}/g, (match, index) => Number(index) < values.length ? String(values[Number(index)] ?? "") : match);
}
