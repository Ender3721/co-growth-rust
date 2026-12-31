import { useSyncExternalStore } from "react";
import { resolveSizes, textRoles, typeScale, type Typography } from "../features/presentation";
import { t, useUiLanguage } from "../i18n";
import { defaultLayout, type Layout } from "./layout";

// Sizes are a display preference on this device. Keep account, skin and document data separate.
const key = "cg.local.text-size";
function readLayout(): Layout {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === "normal") return defaultLayout;
    if (raw === "large") return { ...defaultLayout, size: "large" };
    const saved = JSON.parse(raw);
    if (saved?.sizes && (saved.size === "normal" || saved.size === "large")) {
      return { ...defaultLayout, size: saved.size, sizes: resolveSizes(saved) };
    }
  } catch { /* Storage unavailable or an invalid old preference. */ }
  return defaultLayout;
}

let current = readLayout();
const listeners = new Set<() => void>();
function notify(next: Layout) {
  current = next;
  listeners.forEach(listener => listener());
}
function onStorage(event: StorageEvent) {
  if (!event.key || event.key === key) notify(readLayout());
}
function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}
const snapshot = () => current;
export function usePreferredLayout() {
  return useSyncExternalStore(subscribe, snapshot, () => defaultLayout);
}

function setSizes(size: Typography["size"], sizes?: Typography["sizes"]) {
  try { localStorage.setItem(key, sizes ? JSON.stringify({ size, sizes }) : size); }
  catch { /* Keep live preview usable even when storage is disabled. */ }
  notify({ ...defaultLayout, size, sizes });
}

export function TextSizeSetting() {
  useUiLanguage();
  const layout = usePreferredLayout();
  const sizes = resolveSizes(layout);
  return <div className="ui-text-setting">
    <div className="ui-text-presets">
      <strong>{t("文字大小")}</strong>
      <div className="ui-size-switch lc-switch" role="group" aria-label={t("文字大小")}>
        {(["normal", "large"] as const).map(size =>
          <button type="button" key={size} aria-pressed={!layout.sizes && layout.size === size}
            onClick={() => setSizes(size)}>{size === "normal" ? t("标准") : t("大")}</button>)}
      </div>
    </div>
    <details>
      <summary>{t("单独调整字号")}</summary>
      <div className="ui-size-fields">
        {textRoles.map(role => <label key={role}>
          <span data-ui-text={role}>{t(typeScale[role].label)}</span>
          <select data-size-role={role} value={sizes[role]} aria-label={t("{0}字号", t(typeScale[role].label))}
            onChange={event => setSizes(layout.size, { ...sizes, [role]: Number(event.target.value) })}>
            {typeScale[role].sizes.map(px => <option key={px} value={px}>{px} px</option>)}
          </select>
        </label>)}
      </div>
      <small>{t("只调整界面文字，保留作品原有排版。选择标准或大可重置各项字号。")}</small>
    </details>
  </div>;
}
