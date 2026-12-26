import { useEffect, useRef } from "react";
import { LockKeyhole, UnlockKeyhole } from "lucide-react";
import { t } from "./i18n";

export function BodyEditLock({ locked, disabled, onToggle, onSource, className = "node-icon-button", showText = false }: {
  locked: boolean; disabled?: boolean; onToggle: () => void; onSource: () => void; className?: string; showText?: boolean;
}) {
  const latest = useRef({ disabled, onToggle, onSource }); latest.current = { disabled, onToggle, onSource };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), consumed = useRef(false);
  const clickSuppression = useRef<(() => void) | null>(null);
  const origin = useRef<{ id: number; x: number; y: number } | null>(null), keyHeld = useRef(false);
  const clear = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; origin.current = null; keyHeld.current = false; };
  const cancel = () => { consumed.current = true; clear(); clickSuppression.current?.(); };
  const suppressReleaseClick = (pointerId: number) => {
    clickSuppression.current?.();
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      clearTimeout(expiry); document.removeEventListener("click", click, true); document.removeEventListener("pointerdown", cleanup, true); document.removeEventListener("pointerup", released, true);
      clickSuppression.current = null;
    };
    const click = (event: MouseEvent) => {
      if (!event.detail || event instanceof PointerEvent && event.pointerId !== pointerId) return;
      // A full-screen toolbar can move when editing opens. The release click
      // may land on another button, so consume this gesture before dispatch.
      event.preventDefault(); event.stopImmediatePropagation(); cleanup();
    };
    const released = (event: PointerEvent) => { if (event.pointerId === pointerId) expiry = setTimeout(cleanup, 1000); };
    document.addEventListener("click", click, true); document.addEventListener("pointerdown", cleanup, true); document.addEventListener("pointerup", released, true);
    clickSuppression.current = cleanup;
  };
  const start = () => {
    consumed.current = false;
    timer.current = setTimeout(() => {
      timer.current = null; consumed.current = true;
      if (!latest.current.disabled) { if (origin.current) suppressReleaseClick(origin.current.id); latest.current.onSource(); }
    }, 600);
  };
  useEffect(() => { if (disabled) cancel(); }, [disabled]);
  useEffect(() => { window.addEventListener("blur", cancel); return () => { clear(); clickSuppression.current?.(); window.removeEventListener("blur", cancel); }; }, []);
  const label = t(locked ? "解锁正文" : "锁定正文");
  return <button type="button" className={className} disabled={disabled} aria-label={label} title={`${label} · ${t("长按进入纯文本编辑")}`} style={{ touchAction: "none", userSelect: "none" }}
    onMouseDown={event => event.preventDefault()} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
    onPointerDown={event => {
      if (event.button !== 0 || disabled) return;
      event.preventDefault();
      clear(); origin.current = { id: event.pointerId, x: event.clientX, y: event.clientY }; start();
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => { if (origin.current && Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 8) cancel(); }}
    onPointerUp={() => clear()} onPointerCancel={cancel} onLostPointerCapture={() => clear()}
    onKeyDown={event => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault(); event.stopPropagation();
      if (!keyHeld.current && !event.repeat && !disabled) { clear(); keyHeld.current = true; start(); }
    }} onKeyUp={event => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault(); event.stopPropagation();
      const active = keyHeld.current; clear(); if (active && !consumed.current && !disabled) onToggle();
    }} onBlur={() => { if (keyHeld.current) cancel(); }}
    onClick={event => { event.preventDefault(); event.stopPropagation(); if (consumed.current) { consumed.current = false; return; } if (!disabled) onToggle(); }}>
    {locked ? <LockKeyhole size={showText ? 16 : 13}/> : <UnlockKeyhole size={showText ? 16 : 13}/>}{showText && label}
  </button>;
}
