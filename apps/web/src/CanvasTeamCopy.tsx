import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Users, UserRound } from "lucide-react";
import { session } from "./api";
import { t, useUiLanguage } from "./i18n";
import type { CanvasSummary, Workspace } from "./types";
import "./canvasTeamCopy.css";

export function TeamCopyIcon({ toPersonal = false }: {toPersonal?: boolean} = {}) {
  return toPersonal ? <UserRound size={16} aria-hidden="true" /> : <Users size={16} aria-hidden="true" />;
}

export function CanvasTeamCopy({ canvas, teams, onCopy, variant = "icon", onOpen, toPersonal = false, kind = "画布", disabled = false }: { canvas: Pick<CanvasSummary, "id" | "title">; teams: Workspace[]; onCopy: (id: string, team: string, requestId: string) => Promise<void>; variant?: "icon" | "menu"; onOpen?: () => void; toPersonal?: boolean; kind?: "画布" | "联图"; disabled?: boolean }) {
  useUiLanguage();
  const label = t(toPersonal ? "拉取到个人" : "复制到团队"), openedSession = useRef(session.token);
  const [open, setOpen] = useState(false), [target, setTarget] = useState(teams[0]?.id || "");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const request = useRef(crypto.randomUUID()), saving = useRef(false), dialog = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = trigger.current;
    (dialog.current?.querySelector<HTMLSelectElement>("select") ?? dialog.current?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!saving.current) setOpen(false); }
      if (event.key !== "Tab") return;
      const items = [...(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled),select:not(:disabled)") || [])];
      if (!items.length) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("keydown", keys, true);
      if (previous?.isConnected) {
        const menu = previous.closest("details");
        const visibleTrigger = menu && !menu.open ? menu.querySelector("summary") : previous;
        (visibleTrigger as HTMLElement | undefined)?.focus();
      }
    };
  }, [open]);
  async function copy() {
    if (saving.current || !teams.some(team=>team.id===target)) return;
    if (openedSession.current !== session.token) {setError(t("登录状态已变化，请关闭后重新选择。"));return;}
    saving.current = true; setBusy(true); setError("");
    try { await onCopy(canvas.id, target, request.current); setOpen(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : t("复制失败，请重试。")); }
    finally { saving.current = false; setBusy(false); }
  }
  return <><button ref={trigger} type="button" disabled={disabled} className={variant === "icon" ? "canvas-project-action canvas-team-copy-button" : "canvas-team-copy-menu-item"} title={label} aria-label={variant === "icon" ? t(toPersonal ? "拉取 {0} 到个人" : "复制 {0} 到团队", canvas.title) : label} onClick={() => { openedSession.current = session.token; request.current = crypto.randomUUID(); setError(""); setTarget(teams[0]?.id || ""); setOpen(true); onOpen?.(); }}>{variant === "icon" ? <TeamCopyIcon toPersonal={toPersonal} /> : <><strong>{label}</strong><small>{t(toPersonal ? "保存个人副本，团队原件保留" : "团队独立编辑，个人原件保留")}</small></>}</button>
    {open && createPortal(<div className="confirm-backdrop canvas-team-copy-backdrop" onMouseDown={() => { if (!saving.current) setOpen(false); }}>
      <section ref={dialog} className="confirm-dialog canvas-team-copy-dialog" role="dialog" aria-modal="true" aria-label={label} onMouseDown={event => event.stopPropagation()}>
        <h2>{label}</h2><strong>{canvas.title}</strong>
        <p>{t(toPersonal ? "将已保存的{0}复制到个人空间，团队原件保留。副本可独立编辑。" : "将已保存的{0}复制到团队，个人原件保留。副本可独立编辑。", t(kind))}</p>
        {toPersonal ? null : teams.length ? <label>{t("目标团队")}<select aria-label={t("目标团队")} value={target} disabled={busy} onChange={event => { setTarget(event.target.value); request.current = crypto.randomUUID(); setError(""); }}>{teams.map(team => <option value={team.id} key={team.id}>{team.name}</option>)}</select></label>
          : <p>{t("暂无可编辑的团队，请先创建团队或取得编辑权限。")}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="confirm-actions"><button className="secondary-button inline" disabled={busy} onClick={() => setOpen(false)}>{t("取消")}</button><button className="primary-button inline" disabled={busy || !teams.some(team => team.id === target)} onClick={() => void copy()}>{busy && <LoaderCircle size={16} className="spin" />}{t(busy ? "正在复制…" : "复制")}</button></div>
      </section></div>, document.body)}
  </>;
}
