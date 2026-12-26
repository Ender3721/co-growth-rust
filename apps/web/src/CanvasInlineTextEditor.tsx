import { useLayoutEffect, useRef, useState } from "react";
import { t } from "./i18n";

type InlineTextEditorProps = {
  nodeId: string;
  sessionKey: string;
  content: string;
  readOnly: boolean;
  onCommit: (id: string, sessionKey: string, content: string) => void;
  onFinish: (id: string, sessionKey: string, restoreFocus?: boolean) => void;
  onActivity: () => void;
  onRegisterCommit: (id: string, commit: (() => void) | null) => void;
};

/** The draft stays local until a save, style operation or explicit edit boundary. */
export function CanvasInlineTextEditor(props: InlineTextEditorProps) {
  const { nodeId, sessionKey, readOnly, onRegisterCommit } = props;
  const [draft, setDraft] = useState(props.content);
  const editor = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const composing = useRef(false);
  const finishing = useRef(false);
  const initialFocusPending = useRef(true);
  const value = useRef(props.content);
  const commit = () => latest.current.onCommit(nodeId, sessionKey, (editor.current?.value ?? value.current).slice(0, 100000));
  const finish = (restoreFocus = false) => {
    if (composing.current) { finishing.current = true; return; }
    finishing.current = false;
    latest.current.onFinish(nodeId, sessionKey, restoreFocus);
  };
  const change = (text: string) => {
    initialFocusPending.current = false;
    value.current = text; setDraft(text); latest.current.onActivity();
  };
  useLayoutEffect(() => {
    initialFocusPending.current = true;
    onRegisterCommit(nodeId, commit);
    const input = editor.current;
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(input.value.length, input.value.length);
    // React Flow can focus its selected node after our mount effect. Settle the
    // initial focus after those events, but never steal focus from a user action.
    let frame = 0, passes = 0;
    const settleFocus = () => {
      if (!initialFocusPending.current || latest.current.readOnly) return;
      if (document.activeElement !== input) input?.focus({ preventScroll: true });
      if (++passes < 2) frame = requestAnimationFrame(settleFocus);
      else initialFocusPending.current = false;
    };
    frame = requestAnimationFrame(settleFocus);
    return () => { initialFocusPending.current = false; cancelAnimationFrame(frame); onRegisterCommit(nodeId, null); };
  }, [nodeId, sessionKey, onRegisterCommit]);
  useLayoutEffect(() => {
    let frame = 0;
    const outside = (event: Event) => {
      const target = event.target;
      if (event.type === "pointerdown") initialFocusPending.current = false;
      else if (initialFocusPending.current) return;
      if (target instanceof Element && (target.closest("[data-canvas-object-style-ui]") || editor.current?.contains(target))) {
        finishing.current = false; cancelAnimationFrame(frame); return;
      }
      finishing.current = true;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (finishing.current) finish(); });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("focusin", outside, true); };
  }, [nodeId, sessionKey]);
  return <div className="free-text-inline-wrap">
    <div className="free-text-inline-mirror" aria-hidden="true">{draft + "\u200b"}</div>
    <textarea ref={editor} className="free-text-inline-editor nodrag nopan nowheel" data-canvas-object-inline-editor
      aria-label={t("自由文本内容")} title={t("原位编辑，Esc 或 Ctrl+Enter 完成")} maxLength={100000} readOnly={readOnly}
      value={draft} placeholder={t("输入文字…")} spellCheck={false}
      onChange={event => change(event.target.value)}
      onFocus={() => { finishing.current = false; }}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={event => { composing.current = false; change(event.currentTarget.value); if (finishing.current) finish(); }}
      onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
      onContextMenu={event => event.stopPropagation()}
      onKeyDown={event => {
        initialFocusPending.current = false;
        event.stopPropagation();
        if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
        if (event.key === "Escape" || event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finish(true); }
      }}
      onPaste={event => event.stopPropagation()}
    />
  </div>;
}
