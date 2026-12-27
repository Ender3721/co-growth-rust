import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronUp, Palette } from "lucide-react";
import { placeFloatingToolbar, type ToolbarRect } from "./contextualToolbarPlacement";
import { t } from "./i18n";

const ToolbarSession = createContext<{ expanded: boolean; setExpanded: (expanded: boolean) => void } | null>(null);
/** Canvas-lifetime UI preference; deliberately never written to account or browser storage. */
export function CanvasEditorToolbarSession({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const session = useMemo(() => ({ expanded, setExpanded }), [expanded]);
  return <ToolbarSession.Provider value={session}>{children}</ToolbarSession.Provider>;
}

export type EditorToolbarAnchor = { anchor: ToolbarRect; protectedRects: ToolbarRect[] };
const rect = (value: DOMRect): ToolbarRect => ({ left: value.left, top: value.top, right: value.right, bottom: value.bottom });
const intersect = (a: ToolbarRect, b: ToolbarRect): ToolbarRect | null => {
  const next = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return next.right > next.left && next.bottom > next.top ? next : null;
};

/** Clip caret/selection bounds to the editor's actual scroll viewport. */
export function visibleEditorRect(editor: HTMLElement): ToolbarRect | null {
  const viewport = window.visualViewport;
  let visible: ToolbarRect | null = intersect(rect(editor.getBoundingClientRect()), {
    left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
    right: (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth), bottom: (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)
  });
  for (let parent = editor.parentElement; parent && visible; parent = parent.parentElement) {
    const css = getComputedStyle(parent);
    if (/(auto|scroll|hidden|clip)/.test(`${css.overflowX} ${css.overflowY}`)) visible = intersect(visible, rect(parent.getBoundingClientRect()));
  }
  return visible;
}

export function editorToolbarAnchor(editor: HTMLElement, ranges: ToolbarRect[]): EditorToolbarAnchor | null {
  const visible = visibleEditorRect(editor);
  if (!visible) return null;
  const protectedRects = ranges.map(value => intersect({ left: value.left - 2, right: Math.max(value.right, value.left + 2) + 2, top: value.top, bottom: value.bottom }, visible)).filter((value): value is ToolbarRect => Boolean(value));
  if (!protectedRects.length) return null;
  const anchor = protectedRects[protectedRects.length - 1];
  // A single conservative envelope protects long, heavily marked selections
  // without passing hundreds of inline text rectangles to placement search.
  const envelope = { left: Math.min(...protectedRects.map(item => item.left)), right: Math.max(...protectedRects.map(item => item.right)), top: Math.min(...protectedRects.map(item => item.top)), bottom: Math.max(...protectedRects.map(item => item.bottom)) };
  return { anchor, protectedRects: [envelope] };
}

/** Native textareas do not expose caret geometry, so measure only a hidden mirror. */
export function textareaToolbarAnchor(editor: HTMLTextAreaElement): EditorToolbarAnchor | null {
  const mirror = document.createElement("div"), marker = document.createElement("span"), css = getComputedStyle(editor);
  const bounds = editor.getBoundingClientRect();
  const scaleX = bounds.width / (editor.offsetWidth || bounds.width), scaleY = bounds.height / (editor.offsetHeight || bounds.height);
  for (const key of ["font", "fontSize", "fontFamily", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "textIndent", "textAlign", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "boxSizing", "tabSize"] as const) mirror.style[key] = css[key];
  Object.assign(mirror.style, { position: "fixed", left: "0", top: "0", width: `${editor.offsetWidth}px`, height: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", visibility: "hidden", pointerEvents: "none", borderStyle: "solid" });
  mirror.textContent = editor.value.slice(0, editor.selectionEnd);
  marker.textContent = "\u200b"; mirror.append(marker); document.body.append(mirror);
  const measured = marker.getBoundingClientRect(), lineHeight = Number.parseFloat(css.lineHeight) || Number.parseFloat(css.fontSize) * 1.4;
  const caret = { left: bounds.left + (measured.left - editor.scrollLeft) * scaleX, right: bounds.left + (measured.left - editor.scrollLeft + 2) * scaleX, top: bounds.top + (measured.top - editor.scrollTop) * scaleY, bottom: bounds.top + (measured.top - editor.scrollTop + Math.max(measured.height, lineHeight)) * scaleY };
  mirror.remove();
  return editorToolbarAnchor(editor, [caret]);
}

/** One transient surface for a focused editor; formatting keeps the editor selection. */
export function ContextualEditorToolbar({ ownerId, getEditor, getAnchor, revision, disabled, children }: {
  ownerId: string; getEditor: () => HTMLElement | null; getAnchor: () => EditorToolbarAnchor | null;
  revision?: number | string; disabled?: boolean; children: ReactNode;
}) {
  const session = useContext(ToolbarSession), [localExpanded, setLocalExpanded] = useState(false);
  const expanded = session?.expanded ?? localExpanded, setExpanded = session?.setExpanded ?? setLocalExpanded;
  const panel = useRef<HTMLDivElement>(null), latest = useRef({ getEditor, getAnchor, expanded, setExpanded });
  latest.current = { getEditor, getAnchor, expanded, setExpanded };
  const dismissed = useRef(false), activeRef = useRef(false), refresh = useRef<() => void>(() => {});
  const [active, setActive] = useState(false), [portal, setPortal] = useState<HTMLElement | null>(null);
  const [nodeId, setNodeId] = useState<string | undefined>();
  useEffect(() => {
    const editor = latest.current.getEditor();
    if (!editor || disabled) return;
    setPortal(editor.closest<HTMLDialogElement>("dialog[open]") ?? document.body);
    setNodeId(editor.closest<HTMLElement>(".react-flow__node")?.dataset.id);
    let frame = 0, focusFrame = 0, leaveFrame = 0;
    const owns = (target: EventTarget | null) => target instanceof Node && Boolean(editor.contains(target) || panel.current?.contains(target));
    const updateActive = (next: boolean) => { activeRef.current = next; setActive(next); };
    const place = () => {
      const element = panel.current, anchor = latest.current.getAnchor();
      if (!element || !activeRef.current || !anchor) { if (element) element.style.visibility = "hidden"; return; }
      const viewport = window.visualViewport;
      const viewportBounds = { left: (viewport?.offsetLeft ?? 0) + 8, top: (viewport?.offsetTop ?? 0) + 8, right: (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - 8, bottom: (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 8 };
      const surface = editor.closest<HTMLElement>(".react-flow") ?? editor.closest<HTMLDialogElement>("dialog[open]");
      const boundary = surface ? intersect(viewportBounds, rect(surface.getBoundingClientRect())) : viewportBounds;
      if (!boundary) { element.style.visibility = "hidden"; return; }
      const obstacleRoot = editor.closest<HTMLDialogElement>("dialog[open]") ?? document;
      const obstacles = Array.from(obstacleRoot.querySelectorAll<HTMLElement>(".canvas-editor-toolbar,.canvas-top-notices,.canvas-left-dock,.canvas-right-dock > *,.react-flow__controls,.card-reader-toolbar,.canvas-layer-toolbar,[data-editor-obstacle]")).filter(item => item.getClientRects().length).map(item => rect(item.getBoundingClientRect()));
      const scrollLeft = element.scrollLeft;
      // Placement reserves its own gap inside the viewport boundary.
      const availableWidth = Math.max(48, boundary.right - boundary.left - 16);
      element.style.maxWidth = `${availableWidth}px`;
      let box = element.getBoundingClientRect();
      const card = editor.closest<HTMLElement>('.react-flow__node') ?? editor;
      // The compact restore control sits outside the card, nearest the active line.
      // When the card fills the viewport, retain an accessible text-safe fallback.
      const compactAnchor = { ...anchor, protectedRects: [...anchor.protectedRects, rect(card.getBoundingClientRect())] };
      let placed = !latest.current.expanded ? placeFloatingToolbar({ boundary, ...compactAnchor, obstacles, width: box.width, height: box.height }) : null;
      placed ??= placeFloatingToolbar({ boundary, ...anchor, obstacles, width: box.width, height: box.height });
      if (!placed && box.width > 160) {
        element.style.maxWidth = `${Math.min(160, availableWidth)}px`; box = element.getBoundingClientRect();
        placed = placeFloatingToolbar({ boundary, ...anchor, obstacles, width: box.width, height: box.height });
      }
      element.scrollLeft = scrollLeft;
      element.style.visibility = placed ? "visible" : "hidden";
      if (placed) { element.style.left = `${placed.left}px`; element.style.top = `${placed.top}px`; }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    const scrolled = (event: Event) => {
      // Scrolling the tools changes only the visible controls, not their anchor.
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      schedule();
    };
    refresh.current = schedule;
    const focus = () => { updateActive(!dismissed.current && owns(document.activeElement)); schedule(); };
    const pointer = (event: PointerEvent) => {
      dismissed.current = false; cancelAnimationFrame(leaveFrame);
      if (owns(event.target)) updateActive(true);
      // Let native blur commit the size field before removing its surface.
      else leaveFrame = requestAnimationFrame(() => updateActive(false));
      schedule();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (!editor.contains(event.target as Node)) return;
      if (event.altKey && event.key === "F10") {
        event.preventDefault(); event.stopPropagation(); dismissed.current = false; latest.current.setExpanded(true); updateActive(true);
        focusFrame = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(".contextual-toolbar-body button:not(:disabled),.contextual-toolbar-body input:not(:disabled)")?.focus({ preventScroll: true }));
      } else if (event.key !== "Escape") { dismissed.current = false; updateActive(true); }
      schedule();
    };
    const resize = new ResizeObserver(schedule); resize.observe(editor);
    const movement = new MutationObserver(schedule);
    const transform = editor.closest(".react-flow__viewport");
    if (transform) movement.observe(transform, { attributes: true, attributeFilter: ["style"] });
    focus();
    document.addEventListener("focusin", focus, true); document.addEventListener("pointerdown", pointer, true); document.addEventListener("keydown", keyboard, true);
    document.addEventListener("selectionchange", schedule); document.addEventListener("scroll", scrolled, true); window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule); window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame); cancelAnimationFrame(focusFrame); cancelAnimationFrame(leaveFrame); resize.disconnect(); movement.disconnect(); refresh.current = () => {};
      document.removeEventListener("focusin", focus, true); document.removeEventListener("pointerdown", pointer, true); document.removeEventListener("keydown", keyboard, true);
      document.removeEventListener("selectionchange", schedule); document.removeEventListener("scroll", scrolled, true); window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule); window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [ownerId, disabled]);
  useLayoutEffect(() => { refresh.current(); }, [active, revision, children, expanded]);
  if (!portal || !active || disabled) return null;
  return createPortal(<div ref={panel} className={`rich-markdown-toolbar contextual-editor-toolbar nodrag nopan nowheel${expanded ? '' : ' is-collapsed'}`} data-expanded={expanded} data-rich-toolbar-owner={ownerId} data-canvas-editor-node={nodeId} role="toolbar" aria-label={t("正文格式")} aria-keyshortcuts="Alt+F10"
    onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); setExpanded(false); latest.current.getEditor()?.focus({ preventScroll: true }); }
      else if (!((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s")) event.stopPropagation();
    }}>
      {expanded && <div className="contextual-toolbar-body">{children}</div>}
      <button type="button" className="contextual-toolbar-toggle" aria-expanded={expanded} aria-label={t(expanded ? '收起正文格式' : '展开正文格式')} title={t(expanded ? '收起正文格式' : '展开正文格式')} onMouseDown={event => event.preventDefault()} onClick={() => { setExpanded(!expanded); latest.current.getEditor()?.focus({ preventScroll: true }); }}>{expanded ? <ChevronUp size={16}/> : <Palette size={16}/>}</button>
    </div>, portal);
}
