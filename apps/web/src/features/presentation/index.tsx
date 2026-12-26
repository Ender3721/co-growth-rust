import { t, useUiLanguage, intlLocale } from "../../i18n";
import { UI } from "./Typography";
export { UI, typeScale, textRoles, resolveSizes, typographyStyle,
  type TextRole, type Typography, type TypeSizes } from "./Typography";
export { CardColumnPicker, cardColumnOptions, type CardColumns } from "./CardColumnPicker";
export { LoadingArtwork, LoadingArtTemplate, type LoadingKind } from "./LoadingArtwork";
export { loopDuration as loadingLoopDuration } from "./loadingGeometry";
export { LoadingTransition } from "./LoadingTransition";

export function hostname(url: string) { try { const parsed = new URL(url); return parsed.protocol === "zotero:" ? t("Zotero 阅读器") : parsed.hostname.replace(/^www\./, "") || url; } catch { return url; } }

export function formatCanvasDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? t("刚刚") : date.toLocaleDateString(intlLocale(), { month: "short", day: "numeric" }); }

export function formatBytes(bytes: number) { return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`; }

export function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  useUiLanguage();
  return <div className="empty-state">{icon}<UI.Body as="strong">{title}</UI.Body><UI.Body>{body}</UI.Body></div>;
}

/** Allow a browser paint between committing a surface and handing it over. */
export function afterNextPaint(callback: () => void) {
  let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(callback); });
  return () => cancelAnimationFrame(frame);
}
