import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, CornerUpLeft } from "lucide-react";
import { t } from "./i18n";
import "./backToTop.css";

/** Reads the page's actual scroll container; dialogs can supply their body. */
export function BackToTop({ scrollRef, revision, onReturnToSource }: { scrollRef?: RefObject<HTMLElement | null>; revision?: string; onReturnToSource?: () => void }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const target = () => {
    if (scrollRef) return scrollRef.current;
    for (let element = marker.current?.parentElement; element && element !== document.body; element = element.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight) return element;
    }
    return window;
  };
  useEffect(() => {
    const update = () => { const owner = target(); setVisible(Boolean(owner && (owner === window ? window.scrollY : (owner as HTMLElement).scrollTop) > 400)); };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update, true); window.removeEventListener("resize", update); };
  }, [scrollRef, revision]);
  const actions = (visible || onReturnToSource) && <div className="reading-scroll-actions">
    {onReturnToSource && <button type="button" className="reading-return-source" onClick={onReturnToSource}>
      <CornerUpLeft size={18} aria-hidden="true"/>{t("返回原页面")}
    </button>}
    {visible && <button type="button" className="reading-back-to-top" aria-label={t("回到顶部")} title={t("回到顶部")} onClick={() => {
      marker.current?.focus({ preventScroll: true });
      target()?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }}><ArrowUp size={19} aria-hidden="true"/></button>}
  </div>;
  return <><span className="reading-scroll-marker" ref={marker} tabIndex={-1}/>{scrollRef ? actions : createPortal(actions, document.body)}</>;
}
