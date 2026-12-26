import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "./i18n";
import { BottomNoticeDialogHost } from "./BottomNotice";

export function CanvasCardActionDialog({ title, children, busy = false, closeLabel = t("完成"), className = "", onClose }: { title: string; children: ReactNode; busy?: boolean; closeLabel?: string; className?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return createPortal(<dialog ref={ref} className={`canvas-card-action-dialog ${className}`.trim()} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section onClick={event => event.stopPropagation()}>
      <header><strong>{title}</strong><button type="button" disabled={busy} onClick={onClose}>{closeLabel}</button></header>
      {children}
    </section>
    <BottomNoticeDialogHost/>
  </dialog>, document.body);
}
