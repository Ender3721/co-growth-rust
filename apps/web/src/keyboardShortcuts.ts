import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";

import { api, session } from "./api";

export type ShortcutScope = "canvas" | "linked" | "cards";
export const shortcutScopeLabels: Record<ShortcutScope, string> = { canvas: "画布", linked: "联图", cards: "卡片" };
export const shortcutActions = [
  { id: "canvas.select", scope: "canvas", label: "选择 / 框选", defaults: ["v"] },
  { id: "canvas.pan", scope: "canvas", label: "平移画布", defaults: ["h"] },
  { id: "canvas.menu", scope: "canvas", label: "唤出画布菜单（短按）", defaults: ["Mouse2"] },
  { id: "canvas.boxSelect", scope: "canvas", label: "框选画布要素（长按）", defaults: [] },
  { id: "canvas.dragPan", scope: "canvas", label: "按住拖动画布", defaults: ["Drag+Mouse1"] },
  { id: "canvas.pen", scope: "canvas", label: "画笔", defaults: ["p"] },
  { id: "canvas.eraser", scope: "canvas", label: "橡皮", defaults: ["e"] },
  { id: "canvas.rectangle", scope: "canvas", label: "矩形", defaults: ["r"] },
  { id: "canvas.ellipse", scope: "canvas", label: "椭圆", defaults: ["o"] },
  { id: "canvas.line", scope: "canvas", label: "直线", defaults: ["l"] },
  { id: "canvas.arrow", scope: "canvas", label: "箭头", defaults: ["a"] },
  { id: "canvas.text", scope: "canvas", label: "文本", defaults: ["t"] },
  { id: "canvas.diamond", scope: "canvas", label: "菱形", defaults: [] },
  { id: "canvas.triangle", scope: "canvas", label: "三角形", defaults: [] },
  { id: "canvas.undo", scope: "canvas", label: "撤销", defaults: ["Mod+z"] },
  { id: "canvas.redo", scope: "canvas", label: "重做", defaults: ["Mod+Shift+z", "Mod+y"] },
  { id: "canvas.save", scope: "canvas", label: "保存画布", defaults: ["Mod+s"] },
  { id: "canvas.selectAll", scope: "canvas", label: "全选卡片与对象", defaults: ["Mod+a"] },
  { id: "canvas.duplicate", scope: "canvas", label: "复制绘图对象", defaults: ["Mod+d"] },
  { id: "canvas.delete", scope: "canvas", label: "删除选中项", defaults: ["delete", "backspace"] },
  { id: "canvas.new", scope: "canvas", label: "新建原文卡片", defaults: [] },
  { id: "canvas.question", scope: "canvas", label: "打开直接提问", defaults: [] },
  { id: "canvas.fit", scope: "canvas", label: "适应画布", defaults: [] },
  { id: "canvas.search", scope: "canvas", label: "搜索当前画布", defaults: [] },
  { id: "canvas.reading", scope: "canvas", label: "切换简洁模式", defaults: [] },
  { id: "canvas.compact", scope: "canvas", label: "紧凑 / 还原布局", defaults: [] },
  { id: "canvas.help", scope: "canvas", label: "操作说明与改键", defaults: [] },
  { id: "linked.undo", scope: "linked", label: "撤销结构调整", defaults: ["Mod+z"] },
  { id: "linked.redo", scope: "linked", label: "重做结构调整", defaults: ["Mod+Shift+z", "Mod+y"] },
  { id: "linked.delete", scope: "linked", label: "删除选中节点或连线", defaults: ["delete", "backspace"] },
  { id: "linked.child", scope: "linked", label: "延伸节点", defaults: [] },
  { id: "linked.arrange", scope: "linked", label: "自动布局", defaults: [] },
  { id: "linked.details", scope: "linked", label: "展开 / 收起节点详情", defaults: [] },
  { id: "linked.fit", scope: "linked", label: "适应联图", defaults: [] },
  { id: "linked.save", scope: "linked", label: "保存联图", defaults: ["Mod+s"] },
  { id: "cards.new", scope: "cards", label: "新建当前类型卡片", defaults: [] },
  { id: "cards.question", scope: "cards", label: "打开 AI 问答生成", defaults: [] },
  { id: "cards.multiSelect", scope: "cards", label: "进入 / 退出多选", defaults: [] },
  { id: "cards.list", scope: "cards", label: "切换卡片列表", defaults: [] },
  { id: "cards.packs", scope: "cards", label: "切换卡片包", defaults: [] },
  { id: "cards.save", scope: "cards", label: "保存卡片编辑", defaults: [] },
] as const;
export type ShortcutId = typeof shortcutActions[number]["id"];
export type ShortcutOverrides = Partial<Record<ShortcutId, string[]>>;
type KeyEvent = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"> & { isComposing?: boolean; keyCode?: number; getModifierState?: (key: string) => boolean };
const actions = new Map(shortcutActions.map(action => [action.id, action]));
export function shortcutKeys(id: ShortcutId, overrides: ShortcutOverrides): readonly string[] {
  if (overrides[id] !== undefined) return overrides[id];
  // A saved assignment from before linked.save had a default still owns Ctrl/Cmd+S.
  if (id === "linked.save" && shortcutActions.some(action =>
    action.scope === "linked" && overrides[action.id]?.includes("Mod+s"))) return [];
  return actions.get(id)!.defaults;
}
export const isMouseBinding = (binding: string) => /(?:^|\+)Mouse[0-4]$/.test(binding);
export const isDragBinding = (binding: string) => binding.startsWith("Drag+");
export const isHeldBinding = (binding: string) => /^(Drag|Hold)\+/.test(binding);
export const triggerBase = (binding: string) => isHeldBinding(binding) ? binding.slice(5) : binding;
export const actionBinding = (id: ShortcutId, binding: string) => id === "canvas.dragPan" ? `Drag+${binding}` : id === "canvas.boxSelect" ? `Hold+${binding}` : binding;
export const keyboardKeys = (id: ShortcutId, overrides: ShortcutOverrides) => shortcutKeys(id, overrides).filter(key => !isMouseBinding(key));
export const mouseKeys = (id: ShortcutId, overrides: ShortcutOverrides) => shortcutKeys(id, overrides).filter(isMouseBinding);
export function mouseBinding(event: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string | null {
  if (event.button < 0 || event.button > 4 || (event.ctrlKey && event.metaKey)) return null;
  return [event.ctrlKey || event.metaKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", `Mouse${event.button}`].filter(Boolean).join("+");
}
export function keyBinding(event: KeyEvent): string | null {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState?.("AltGraph") || (event.ctrlKey && event.metaKey)) return null;
  const key = event.key.toLowerCase();
  if (["control", "meta", "alt", "shift", "dead", "process", "unidentified"].includes(key)) return null;
  return [event.ctrlKey || event.metaKey ? "Mod" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", key].filter(Boolean).join("+");
}
export function matchesShortcut(event: KeyEvent, id: ShortcutId, overrides: ShortcutOverrides): boolean {
  const key = keyBinding(event); return !!key && shortcutKeys(id, overrides).includes(key);
}
export function formatShortcut(binding: string): string {
  if (isHeldBinding(binding)) return formatShortcut(binding.slice(5)) + (isDragBinding(binding) ? "拖动" : "按住");
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const mouseLabels: Record<string, string> = { Mouse0: "左键", Mouse1: "中键", Mouse2: "右键", Mouse3: "侧键后退", Mouse4: "侧键前进" };
  return binding.split("+").map(key => mouseLabels[key] || (key === "Mod" ? mac ? "⌘" : "Ctrl" : key === "delete" ? "Delete" : key === "backspace" ? "Backspace" : key.length === 1 ? key.toUpperCase() : key)).join("+");
}
export function shortcutLabel(id: ShortcutId, overrides: ShortcutOverrides) { return shortcutKeys(id, overrides).map(formatShortcut).join(" / "); }
export function shortcutTitle(label: string, id: ShortcutId, overrides: ShortcutOverrides) { const keys = shortcutLabel(id, overrides); return keys ? `${label}（${keys}）` : label; }
export function shortcutAria(id: ShortcutId, overrides: ShortcutOverrides) {
  return keyboardKeys(id, overrides).filter(key => !isHeldBinding(key)).flatMap(binding => binding.startsWith("Mod+") ? [binding.replace("Mod+", "Control+"), binding.replace("Mod+", "Meta+")] : [binding]).join(" ") || undefined;
}

export function bindingProblem(id: ShortcutId, keys: readonly string[], overrides: ShortcutOverrides): string {
  for (const binding of keys) {
    const drag = isHeldBinding(binding), input = triggerBase(binding);
    if (actionBinding(id, input) !== binding) return "此操作的触发方式不匹配，请重新录入。";
    const parts = input.split("+"), key = parts[parts.length - 1];
    if (isMouseBinding(input)) {
      if (!/^(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?Mouse[0-4]$/.test(input)) return "无效的鼠标组合，请重新设置。";
      if (["Mouse0", "Shift+Mouse0", "Alt+Mouse0"].includes(input)) return "普通左键、Shift＋左键与 Alt＋左键保留用于选择、绘写和拖动，请加其他修饰键或换一个鼠标键。";
    } else {
    if (!/^(?:(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?)(?:[a-z0-9]|f[1-9]|f1[0-2]|delete|backspace|[\[\];',./`\-\\=])$/.test(input)) return "这个按键保留用于文字输入、焦点移动或取消操作，请换一个组合。";
    if (["f1", "f5", "f6", "f10", "f11", "f12"].includes(key) ||
        (parts.includes("Mod") && ["c", "v", "x", "l", "t", "w", "n", "r", "q", "p", "h", "j"].includes(key)) ||
        (parts.includes("Alt") && (parts.includes("Mod") || ["f4", "d"].includes(key)))) return "这个组合保留给浏览器、系统或文字剪贴板，请换一个组合。";
    }
    const conflict = shortcutActions.find(action => action.id !== id && action.scope === actions.get(id)!.scope && shortcutKeys(action.id, overrides).some(other => {
      if (triggerBase(other) !== input) return false;
      const otherDrag = isHeldBinding(other);
      if ((id === "canvas.menu" && otherDrag) || (action.id === "canvas.menu" && drag)) return false;
      // Preserve old click preferences over implicit defaults introduced later.
      if ((id === "canvas.menu" && overrides[id] === undefined) || (action.id === "canvas.menu" && overrides[action.id] === undefined)) return false;
      if ((id === "canvas.dragPan" && overrides[id] === undefined && !otherDrag) || (action.id === "canvas.dragPan" && overrides[action.id] === undefined && !drag)) return false;
      return true;
    }));
    if (conflict) return `与「${shortcutScopeLabels[conflict.scope]} · ${conflict.label}」冲突，请先修改该操作或换一个组合。`;
  }
  return "";
}

let account = "guest";
let snapshot: ShortcutOverrides = {};
const listeners = new Set<() => void>();
type PrimaryCounts = Partial<Record<ShortcutId, number>>;
let primaryCounts: PrimaryCounts = {};
const storageKey = (version = 2) => `cg.shortcuts.v${version}:${encodeURIComponent(account)}`;
type SavedKeys = { bindings: ShortcutOverrides; primaryCounts: PrimaryCounts };
type AccountKeys = SavedKeys & { revision: number; user_id: string };
type Owner = { id: string; token: string };
let owner: Owner | null = null;
let revision = 0;
let readVersion = 0;
let phase: "ready" | "loading" | "saving" | "failed" = "ready";
const emptyKeys = (): SavedKeys => ({ bindings:{}, primaryCounts:{} });

function decode(value: unknown, counts: unknown, legacy = false): SavedKeys | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const next = emptyKeys();
  for (const action of shortcutActions) {
    const keys = (value as ShortcutOverrides)[action.id];
    if (keys === undefined) continue;
    if (!Array.isArray(keys) || keys.length > 3 || !keys.every(key => typeof key === "string")) {
      if (legacy) continue;
      return null;
    }
    next.bindings[action.id] = keys;
    const count = (counts as PrimaryCounts | null)?.[action.id];
    if (count !== undefined && Number.isInteger(count) && count >= 0 && count <= keys.length) next.primaryCounts[action.id] = count;
  }
  return shortcutActions.some(action => bindingProblem(action.id, shortcutKeys(action.id,next.bindings),next.bindings)) ? null : next;
}

function readLocal(): SavedKeys | null {
  try {
    const v2 = localStorage.getItem(storageKey());
    const raw = v2 ?? localStorage.getItem(storageKey(1));
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return v2 !== null ? decode(parsed?.bindings,parsed?.primaryCounts,true) : decode(parsed,null,true);
  } catch { return null; }
}
function notify() { listeners.forEach(listener => listener()); }
function applyKeys(keys: SavedKeys) {
  primaryCounts = keys.primaryCounts; snapshot = keys.bindings; notify();
}
function setPhase(value: typeof phase) { phase = value; notify(); }
const active = (value: Owner) => value === owner && value.token === session.token;
const path = "/settings/shortcuts";
function put(keys: SavedKeys, base: number) {
  return api<AccountKeys>(path,{method:"PUT",body:JSON.stringify({...keys,revision:base}),keepalive:true,signal:AbortSignal.timeout(10000)});
}
function accept(response: AccountKeys, who: Owner) {
  if (!active(who)) return;
  const keys = decode(response.bindings,response.primaryCounts);
  if (response.user_id !== who.id || !Number.isSafeInteger(response.revision) || response.revision < 0 || !keys) throw new Error("invalid_shortcut_settings");
  revision = response.revision;
  if (revision > 0) {
    try { localStorage.setItem(storageKey(), JSON.stringify(keys)); } catch { /* Account copy is available. */ }
  }
  phase = "ready"; applyKeys(keys);
}
export async function refreshShortcuts() {
  const who = owner;
  if (!who || !active(who) || phase === "saving") return;
  const version = ++readVersion;
  const current = () => active(who) && readVersion === version;
  try {
    const get = () => api<AccountKeys>(path,{signal:AbortSignal.timeout(10000)});
    let response = await get();
    if (!current()) return;
    if (response.user_id !== who.id) throw new Error("wrong_shortcut_account");
    // A missing server copy differs from an explicit reset. Only the former
    // may inherit this user's old v1/v2 browser settings.
    const legacy = response.revision === 0 ? readLocal() : null;
    if (legacy) {
      setPhase("saving");
      try { response = await put(legacy,0); }
      catch (error) {
        if ((error as {status?:number}).status !== 409 || !current()) throw error;
        response = await get();
      }
    }
    if (current()) accept(response,who);
  } catch { if (current()) setPhase("failed"); }
}
/** Legacy three-binding rows retain every alias, visibly grouped in the first slot. */
export function shortcutSlots(id: ShortcutId, overrides: ShortcutOverrides): [readonly string[], readonly string[]] {
  const keys = shortcutKeys(id, overrides);
  const count = primaryCounts[id] ?? (keys.length > 2 ? keys.length - 1 : Math.min(1, keys.length));
  return [keys.slice(0, count), keys.slice(count)];
}
export function setShortcutAccount(id?: string, token?: string) {
  const next = id || "guest";
  if (account === next && (owner?.token || "") === (token || "")) return;
  ++readVersion; account = next; revision = 0;
  owner = id && token ? {id,token} : null;
  phase = owner ? "loading" : "ready";
  applyKeys(readLocal() ?? emptyKeys());
  if (owner) void refreshShortcuts();
}
if (typeof window !== "undefined") {
  try { account = JSON.parse(localStorage.getItem("cg.user") || "null")?.id || "guest"; } catch { /* Guest view. */ }
  applyKeys(readLocal() ?? emptyKeys());
  window.addEventListener("storage", event => {
    if (event.key !== storageKey() && event.key !== storageKey(1) && event.key !== null) return;
    if (owner) void refreshShortcuts(); else applyKeys(readLocal() ?? emptyKeys());
  });
  window.addEventListener("focus", () => void refreshShortcuts());
  window.addEventListener("online", () => void refreshShortcuts());
}
export function useShortcutAccount(id?: string, token?: string) {
  useLayoutEffect(() => {
    setShortcutAccount(id,token);
    return () => setShortcutAccount();
  }, [id,token]);
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useShortcutBindings() { return useSyncExternalStore(subscribe, () => snapshot, () => snapshot); }
export function useShortcutSyncPhase() { return useSyncExternalStore(subscribe, () => phase, () => phase); }

async function persist(next: ShortcutOverrides, counts: PrimaryCounts = {}): Promise<string> {
  const keys = { bindings:next, primaryCounts:counts }, who = owner;
  if (!who) {
    try { localStorage.setItem(storageKey(),JSON.stringify(keys)); applyKeys(keys); return ""; }
    catch { return "本浏览器无法保存快捷键。"; }
  }
  if (!active(who) || phase !== "ready") return "请等待账号按键同步后再修改。";
  const previous = {bindings:snapshot,primaryCounts};
  ++readVersion; phase = "saving"; applyKeys(keys);
  try {
    const reply = await put(keys,revision);
    if (!active(who)) return "账号已切换。";
    accept(reply,who); return "";
  } catch (error) {
    if (!active(who)) return "账号已切换。";
    phase = "failed"; applyKeys(previous);
    if ((error as {status?:number}).status === 409) {
      await refreshShortcuts();
      return "其他设备已更新按键，请核对后重新设置。";
    }
    return "无法确认保存结果，请重新同步。";
  }
}
export function changeShortcut(id: ShortcutId, keys?: string[]) {
  const next = { ...snapshot };
  if (keys === undefined) delete next[id]; else next[id] = [...keys, ...mouseKeys(id, snapshot)];
  const error = bindingProblem(id, shortcutKeys(id, next), next);
  const counts = { ...primaryCounts }; delete counts[id];
  return error || persist(next, counts);
}
export function changeMouseShortcut(id: ShortcutId, binding?: string) {
  if (binding && !isMouseBinding(binding)) return "请使用鼠标按键。";
  const next = { ...snapshot, [id]: [...keyboardKeys(id, snapshot), ...(binding ? [actionBinding(id, binding)] : [])] };
  const counts = { ...primaryCounts }; delete counts[id];
  return bindingProblem(id, shortcutKeys(id, next), next) || persist(next, counts);
}
export function changeTriggerSlot(id: ShortcutId, slot: 0 | 1, binding: string) {
  const groups = shortcutSlots(id, snapshot).map(keys => [...keys]);
  const value = actionBinding(id, binding);
  if (groups[1 - slot].includes(value)) return "另一个触发格已使用这个组合。";
  groups[slot] = [value];
  const next = { ...snapshot, [id]: groups.flat() };
  const error = bindingProblem(id, shortcutKeys(id, next), next);
  return error || persist(next, { ...primaryCounts, [id]: groups[0].length });
}
export function resetShortcuts(scope?: ShortcutScope) {
  const next = { ...snapshot }, counts = { ...primaryCounts };
  for (const action of shortcutActions) if (!scope || action.scope === scope) { delete next[action.id]; delete counts[action.id]; }
  return persist(next, counts);
}

/** Only an interactive, visible workspace in the topmost dialog may respond. */
export function activeShortcutRoot(root: HTMLElement | null): root is HTMLElement {
  if (!root || root.closest("[inert]") || !root.getClientRects().length) return false;
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>("dialog[open],[role=dialog],[aria-modal=true],.confirm-backdrop")).filter(item => item.getClientRects().length);
  const top = dialogs[dialogs.length - 1];
  return !top || top.contains(root);
}

export function shortcutTargetAllowed(event: MouseEvent | KeyboardEvent | ClipboardEvent, root: HTMLElement | null, allowInput = false): boolean {
  if (event.defaultPrevented || ("isComposing" in event && event.isComposing) || ("keyCode" in event && event.keyCode === 229)) return false;
  if (!activeShortcutRoot(root)) return false;
  const target = event.target instanceof Element ? event.target : document.activeElement;
  if (target?.closest("[data-shortcut-settings],[role=menu]")) return false;
  const backdrop = target?.closest(".confirm-backdrop");
  if (backdrop && !backdrop.contains(root)) return false;
  if (target && target !== document.body && !root.contains(target)) return false;
  if (!allowInput && target?.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])")) return false;
  return true;
}

export type ShortcutHandlers = Partial<Record<ShortcutId, (() => void) | undefined>>;
export const mouseControls = "button,a,input,textarea,select,summary,[contenteditable]:not([contenteditable=false]),[data-shortcut-settings],[role=menu],.canvas-left-dock,.canvas-right-dock,.canvas-editor-toolbar,.react-flow__controls,.react-flow__minimap,.react-flow__handle,.react-flow__resize-control";
/** Mouse bindings are clicks on the workspace. A drag never executes a command. */
export function useMouseShortcutActions(root: RefObject<HTMLElement | null>, handlers: ShortcutHandlers) {
  const overrides = useShortcutBindings();
  const latest = useRef({ handlers, overrides }); latest.current = { handlers, overrides };
  useEffect(() => {
    type Gesture = { id: ShortcutId; binding: string; pointer: number; button: number; x: number; y: number; moved: boolean; root: HTMLElement };
    let gesture: Gesture | undefined;
    let tail: { button: number; root: HTMLElement; until: number } | undefined;
    const consume = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    const eligible = (event: MouseEvent) => shortcutTargetAllowed(event, root.current) && !(event.target instanceof Element && event.target.closest(mouseControls));
    const down = (event: PointerEvent) => {
      gesture = undefined; tail = undefined;
      if (event.button === 0 && event.target instanceof Element && event.target.closest(".canvas-draw-surface")) return;
      if (event.pointerType !== "mouse" || !eligible(event) || event.buttons !== [1, 4, 2, 8, 16][event.button]) return;
      const binding = mouseBinding(event);
      // A configured but unavailable action still owns its combination, so a
      // disabled side-button action cannot unexpectedly navigate away.
      const match = binding && Object.keys(latest.current.handlers).find(id => mouseKeys(id as ShortcutId, latest.current.overrides).includes(binding));
      if (!match || !root.current) return;
      gesture = { id: match as ShortcutId, binding: binding!, pointer: event.pointerId, button: event.button, x: event.clientX, y: event.clientY, moved: false, root: root.current };
      consume(event);
    };
    const move = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointer) return;
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 6 || event.buttons !== [1, 4, 2, 8, 16][gesture.button]) gesture.moved = true;
      consume(event);
    };
    const up = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointer || event.button !== gesture.button) return;
      const current = gesture;
      const allowed = eligible(event) && root.current === current.root && !current.moved && event.buttons === 0 && Math.hypot(event.clientX - current.x, event.clientY - current.y) <= 6 && mouseBinding(event) === current.binding;
      gesture = undefined;
      tail = { button: current.button, root: current.root, until: performance.now() + 800 };
      consume(event);
      if (allowed && mouseKeys(current.id, latest.current.overrides).includes(current.binding)) latest.current.handlers[current.id]?.();
    };
    const compatibility = (event: MouseEvent) => {
      if (gesture && event.type === "mousedown" && event.button !== gesture.button) gesture.moved = true;
      const owner = gesture || (tail && performance.now() <= tail.until ? tail : undefined);
      if (owner && event.button === owner.button && event.target instanceof Node && owner.root.contains(event.target)) consume(event);
    };
    const cancel = () => { gesture = undefined; tail = undefined; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancel);
    const compatibilityEvents = ["mousedown", "mouseup", "click", "auxclick", "contextmenu", "dblclick"] as const;
    compatibilityEvents.forEach(type => window.addEventListener(type, compatibility, true));
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancel);
      compatibilityEvents.forEach(type => window.removeEventListener(type, compatibility, true));
    };
  }, [root]);
}
export function useShortcutActions(root: RefObject<HTMLElement | null>, handlers: ShortcutHandlers) {
  useMouseShortcutActions(root, handlers);
  const overrides = useShortcutBindings();
  const latest = useRef({ handlers, overrides }); latest.current = { handlers, overrides };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!shortcutTargetAllowed(event, root.current)) return;
      for (const [id, handler] of Object.entries(latest.current.handlers)) {
        if (handler && matchesShortcut(event, id as ShortcutId, latest.current.overrides)) {
          event.preventDefault();
          if (!event.repeat) handler();
          return;
        }
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [root]);
  return overrides;
}

/** Modified save keys also work in the owning editor, without catching another dialog. */
export function useShortcutSave(root: RefObject<HTMLElement | null>, id: ShortcutId, save?: () => void) {
  useMouseShortcutActions(root, { [id]: save });
  const overrides = useShortcutBindings();
  const latest = useRef({ save, overrides }); latest.current = { save, overrides };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!latest.current.save || !matchesShortcut(event, id, latest.current.overrides) ||
          !shortcutTargetAllowed(event, root.current, event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      if (!event.repeat) latest.current.save();
    };
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [root, id]);
  return overrides;
}
