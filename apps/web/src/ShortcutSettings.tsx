import { t, useUiLanguage } from "./i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { changeTriggerSlot, formatShortcut, keyBinding, mouseBinding, refreshShortcuts, resetShortcuts, shortcutActions, shortcutScopeLabels, shortcutSlots, useShortcutBindings, useShortcutSyncPhase, type ShortcutId, type ShortcutScope } from "./keyboardShortcuts";
import "./shortcutSettings.css";

function TriggerText({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const wheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const before = el.scrollLeft; el.scrollLeft += event.deltaX || event.deltaY;
      if (el.scrollLeft !== before) { event.preventDefault(); event.stopPropagation(); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  return <span ref={ref} className="shortcut-trigger-text">{children}</span>;
}

export function ShortcutSettings({ initialScope }: { initialScope?: ShortcutScope }) {
  useUiLanguage();
  const [scope, setScope] = useState<ShortcutScope>(initialScope ?? "canvas");
  const overrides = useShortcutBindings();
  const sync = useShortcutSyncPhase();
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const suppressClick = useRef(false);
  const result = (problem: string, success: string) => { setError(problem); setMessage(problem ? "" : success); };
  const record = async (id: ShortcutId, slot: 0 | 1, binding: string) => {
    const problem = await changeTriggerSlot(id, slot, binding);
    result(problem, problem ? "" : `已设置${slot === 0 ? "首选" : "备选"}触发`);
    if (!problem) setRecording(null);
  };
  const rows = shortcutActions.filter(action => (action.scope === scope) && `${action.label}${shortcutScopeLabels[action.scope]}`.includes(query.trim()));
  return <section className="shortcut-settings" data-shortcut-settings aria-label="自定义快捷键">
    <label className="shortcut-settings-scope">{t("操作范围")}<select aria-label={t("操作范围")} value={scope} onChange={event=>{setScope(event.target.value as ShortcutScope);setQuery("");setRecording(null);setError("");setMessage("");}}>{(Object.keys(shortcutScopeLabels) as ShortcutScope[]).map(value=><option key={value} value={value}>{t(shortcutScopeLabels[value])}</option>)}</select></label>
    <div className="shortcut-settings-heading">
      <input type="search" aria-label="查找快捷键操作" placeholder="查找操作" value={query} onChange={event => { setQuery(event.target.value); setRecording(null); }}/>
      <button type="button" className="secondary-button inline" title={t("恢复当前范围默认按键")} disabled={sync !== "ready"} onClick={async () => { setRecording(null); result(await resetShortcuts(scope), t("已恢复{0}默认按键", t(shortcutScopeLabels[scope]))); }}>恢复默认</button>
    </div>
    <details className="shortcut-settings-notes"><summary>滚轮、手势与改键</summary>
      <p><strong>滚轮</strong>　卡片内容一屏放不下时，滚动读正文。内容已完整显示或鼠标在空白处时，滚动缩放画布。</p>
      <p><strong>Ctrl＋滚轮</strong>　在长卡上缩放画布。松开 Ctrl，继续滚动读卡。</p>
      <p><strong>建卡与编辑</strong>　框选或平移时，双击空白处建卡。双击正文编辑，简洁模式点一下即可。</p>
      <p><strong>拖入文件</strong>　拖到卡片上加附件，拖到空白处建文件卡。</p>
      <p><strong>菜单与框选</strong>　两者设为同一键后，轻按打开菜单，按住并移动鼠标框选。</p>
      <p><strong>改键</strong>　点首选或备选格，再按想用的键盘或鼠标组合。按 Esc 取消。</p>
    </details>
    {sync === "failed" ? <p className="shortcut-settings-error" role="alert">账号按键同步失败。 <button type="button" onClick={() => { setError(""); setMessage(""); void refreshShortcuts(); }}>重新同步</button></p> : error && <p className="shortcut-settings-error" role="alert">{error}</p>}
    {sync !== "failed" && (message || sync !== "ready") && <span className="shortcut-settings-status" role="status">{sync === "loading" ? "正在读取账号按键…" : sync === "saving" ? "正在保存到账号…" : message}</span>}
    <div className="shortcut-settings-columns" aria-hidden="true"><span>操作</span><span>首选触发</span><span>备选触发</span></div>
    <div className="shortcut-settings-list">{rows.map(action => <div className="shortcut-setting-row" key={action.id} data-shortcut-id={action.id}>
      <div className="shortcut-setting-name" title={action.label}><strong>{action.label}</strong></div>
      {([0, 1] as const).map(slot => {
        const token = `${action.id}:${slot}`, active = recording === token;
        const label = shortcutSlots(action.id, overrides)[slot].map(formatShortcut).join(" / ") || "未设置";
        return <button key={slot} type="button" className="shortcut-trigger-input" data-trigger-slot={slot} disabled={sync !== "ready"}
          aria-label={`${shortcutScopeLabels[action.scope]} · ${action.label}${slot === 0 ? "首选" : "备选"}触发`} aria-pressed={active} title={active ? "按下键盘或鼠标组合，Esc 取消" : label}
          onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } setRecording(token); setError(""); setMessage(""); }}
          onPointerDown={event => {
            suppressClick.current = false;
            if (!active || event.pointerType !== "mouse") return;
            event.preventDefault(); event.stopPropagation(); suppressClick.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            const binding = mouseBinding(event.nativeEvent); if (binding) record(action.id, slot, binding);
          }}
          onPointerUp={event => { if (event.button > 0) event.preventDefault(); }}
          onMouseDown={event => { if (event.button > 0) event.preventDefault(); }} onMouseUp={event => { if (event.button > 0) event.preventDefault(); }}
          onContextMenu={event => event.preventDefault()} onAuxClick={event => event.preventDefault()}
          onBlur={() => { setRecording(null); suppressClick.current = false; }}
          onKeyDown={event => {
            if (!active || event.key === "Tab") return;
            event.preventDefault(); event.stopPropagation();
            if (event.key === "Escape") { setRecording(null); return; }
            if (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            const binding = keyBinding(event.nativeEvent); if (binding) record(action.id, slot, binding);
          }}
        ><TriggerText>{active ? "请按键…" : label}</TriggerText></button>;
      })}
    </div>)}</div>
    {!rows.length && <p>没有匹配的操作。</p>}
  </section>;
}
