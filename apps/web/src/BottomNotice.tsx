import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode, type RefCallback } from "react";
import { createPortal } from "react-dom";
import "./bottomNotice.css";

const NoticeHost = createContext<HTMLDivElement | null | undefined>(undefined);
const DialogNoticeHost = createContext<RefCallback<HTMLDivElement> | undefined>(undefined);

export function BottomNoticeProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [dialogs, setDialogs] = useState<HTMLDivElement[]>([]);
  const attach = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    setDialogs(current => [...current, element]);
    return () => setDialogs(current => current.filter(item => item !== element));
  }, []);
  return <DialogNoticeHost.Provider value={attach}>
    <NoticeHost.Provider value={dialogs[dialogs.length - 1] ?? host}>
      {children}
      {createPortal(<div ref={setHost} className="bottom-notice-stack" />, document.body)}
    </NoticeHost.Provider>
  </DialogNoticeHost.Provider>;
}

/** A modal dialog is above body portals and makes them inert. */
export function BottomNoticeDialogHost() {
  const attach = useContext(DialogNoticeHost);
  return attach ? <div ref={attach} className="bottom-notice-stack" /> : null;
}

export function BottomNotice({ order, children }: { order: number; children: ReactNode }) {
  const host = useContext(NoticeHost);
  const [slot] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    if (!host) return;
    slot.className = "bottom-notice-slot";
    slot.style.order = String(order);
    slot.dataset.noticeOrder = String(order);
    host.appendChild(slot);
    host.scrollTop = host.scrollHeight;
    return () => { slot.remove(); };
  }, [host, slot, order]);
  // Mobile retains its existing presentation until it opts into the shared host.
  return host === undefined ? <>{children}</> : createPortal(children, slot);
}
