export type Skin = { version: 1; enabled: boolean; accent: string; background: string; paper: string; font: "system" | "sans" | "serif"; radius: number };
export const DEFAULT_SKIN: Skin = { version: 1, enabled: false, accent: "#0f7b67", background: "#f3f5f3", paper: "#ffffff", font: "system", radius: 6 };
export const GRAPHITE_SKIN: Skin = { ...DEFAULT_SKIN, enabled: true, accent: "#292929", background: "#f6f6f6", radius: 4 };
export const SKIN_KEY = "cg.web-skin.v1";
const color = (v: unknown, fallback: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback;
function sameAppearance(a: Skin, b: Skin): boolean {
  return a.accent === b.accent && a.background === b.background && a.paper === b.paper && a.font === b.font && a.radius === b.radius;
}

export function normalizeSkin(value: unknown): Skin {
  if (!value || typeof value !== "object" || (value as Skin).version !== 1) return { ...DEFAULT_SKIN };
  const s = value as Skin;
  if (s.enabled !== true) return { ...DEFAULT_SKIN };
  const normalized: Skin = {
    version: 1,
    enabled: true,
    accent: color(s.accent, DEFAULT_SKIN.accent),
    background: color(s.background, DEFAULT_SKIN.background),
    paper: color(s.paper, DEFAULT_SKIN.paper),
    font: s.font === "sans" || s.font === "serif" ? s.font : "system",
    radius: Number.isFinite(s.radius) ? Math.round(Math.max(0, Math.min(18, s.radius))) : DEFAULT_SKIN.radius
  };
  // The previous release saved Classic Green as an enabled preset.
  return sameAppearance(normalized, DEFAULT_SKIN) ? { ...DEFAULT_SKIN } : normalized;
}
function luminance(hex: string): number {
  const [r,g,b] = hex.slice(1).match(/../g)!.map(n => { const c = parseInt(n,16)/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4; });
  return .2126*r+.7152*g+.0722*b;
}
const defaultInkLuminance = luminance("#18211e");
export function readableInk(hex: string): string {
  const light = luminance(hex) + .05;
  if (1.05 / light >= 4.5) return "#ffffff";
  return light / (defaultInkLuminance + .05) >= 4.5 ? "#18211e" : "#000000";
}
let saved = { ...DEFAULT_SKIN };
try { saved = normalizeSkin(JSON.parse(localStorage.getItem(SKIN_KEY) || "null")); } catch { /* Defaults survive damaged or unavailable storage. */ }
export const getSavedSkin = () => ({ ...saved });
const variables = ["--ink","--muted","--line","--line-strong","--paper","--surface","--teal","--teal-soft","--skin-background","--skin-on-accent","--skin-radius","--skin-font"];
export function applySkin(skin: Skin) {
  const root = document.documentElement;
  const graphite = skin.enabled && sameAppearance(skin, GRAPHITE_SKIN);
  if (graphite) root.dataset.palette = "graphite";
  else delete root.dataset.palette;
  if (!skin.enabled || graphite || sameAppearance(skin, DEFAULT_SKIN)) {
    delete root.dataset.webSkin;
    delete root.dataset.skinTone;
    delete root.dataset.canvasTone;
    variables.forEach(name => root.style.removeProperty(name));
    return;
  }
  root.dataset.webSkin = "custom";
  const ink = readableInk(skin.paper);
  root.dataset.skinTone = ink === "#ffffff" ? "dark" : "light";
  root.dataset.canvasTone = readableInk(skin.background) === "#ffffff" ? "dark" : "light";
  const font = skin.font === "serif" ? 'Georgia, "Noto Serif SC", "SimSun", serif' : skin.font === "sans" ? 'Arial, "Microsoft YaHei", sans-serif' : 'Inter, "Microsoft YaHei", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const values: Record<string,string> = { "--ink":ink,"--muted":`color-mix(in srgb, ${ink} 68%, ${skin.paper})`,"--line":`color-mix(in srgb, ${ink} 18%, ${skin.paper})`,"--line-strong":`color-mix(in srgb, ${ink} 30%, ${skin.paper})`,"--paper":skin.paper,"--surface":`color-mix(in srgb, ${skin.paper} 94%, ${ink})`,"--teal":skin.accent,"--teal-soft":`color-mix(in srgb, ${skin.accent} 12%, ${skin.paper})`,"--skin-background":skin.background,"--skin-on-accent":readableInk(skin.accent),"--skin-radius":`${skin.radius}px`,"--skin-font":font };
  Object.entries(values).forEach(([key,value]) => root.style.setProperty(key,value));
}
export function adoptSkin(skin: Skin) {
  saved = normalizeSkin(skin);
  applySkin(saved);
}
export function saveSkin(skin: Skin) {
  const normalized = normalizeSkin(skin);
  if (normalized.enabled) localStorage.setItem(SKIN_KEY, JSON.stringify(normalized)); else localStorage.removeItem(SKIN_KEY);
  adoptSkin(normalized);
}
if (typeof document !== "undefined") applySkin(saved);
