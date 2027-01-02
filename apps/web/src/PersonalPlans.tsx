import { t, useUiLanguage } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Check, ClipboardList, CloudUpload, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { api, post } from "./api";
import "./personalPlans.css";

type Plan = { id: string; title: string; notes: string; due_date: string | null; priority: "normal" | "important"; completed: boolean; version: number };
type Draft = Pick<Plan, "title" | "notes" | "due_date" | "priority" | "completed">;
const emptyDraft = (): Draft => ({ title: "", notes: "", due_date: null, priority: "normal", completed: false });
const fields = (plan: Plan): Draft => ({ title: plan.title, notes: plan.notes, due_date: plan.due_date, priority: plan.priority, completed: plan.completed });
// Older Android WebViews support AbortController but not AbortSignal.timeout.
async function planRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);
  try {
    if (path.startsWith("account/plans")) {
      const url = new URL(path, "https://local.invalid/");
      const id = url.pathname.split("/")[3];
      const command = options.method === "DELETE"
        ? {action:"deletePlan", id, version:Number(url.searchParams.get("version"))}
        : options.body ? {action:"writePlan", id, draft:JSON.parse(String(options.body))}
        : {action:"plans"};
      return await post<T>("/online", command, {signal:controller.signal});
    }
    return await api<T>(path, { ...options, signal: controller.signal });
  }
  finally { window.clearTimeout(timer); }
}
function message(error: unknown) {
  const value = error instanceof Error ? error.message : "";
  if ((error as {status?:number})?.status===409 || value === "plan_version_conflict") return t("这条计划已更新或删除，列表已刷新。请保留草稿，重新打开最新计划后再修改。");

  if ((error as { status?: number })?.status === 401) return t("登录已过期，请重新登录后查看计划。");
  if ((error as { status?: number })?.status === 403) return t("请双击 Co-Growth.exe 重新打开本地版。");
  if (value === "api_unreachable") return t("请检查本地版是否仍在运行。");
  if (value === "request_timeout") return t("读取或保存计划超时，请重试。");
  if (value === "offline_read_only") return t("当前为离线只读，连接电脑后可编辑计划。");
  return t("未能读取或保存计划，请重试。");
}
export function PersonalPlans({space, offline=false, cloud=false, requestAccess}: {
  space:string; offline?:boolean; cloud?:boolean; requestAccess?:()=>void
}) {
  const [local, setLocal] = useState(false);
  const [copy, setCopy] = useState<Draft>();
  const account = cloud && !local;
  // Opening a draft must never send its content. Only the account form can submit it.
  useEffect(() => { if (copy) setCopy(undefined); }, [copy]);
  return <PlanList key={account ? "account" : space} space={space} account={account} offline={account&&offline}
    requestAccess={requestAccess ? () => {setLocal(false);requestAccess();} : undefined}
    keepLocal={() => setLocal(true)} initialDraft={account ? copy : undefined}
    copyToAccount={cloud && local && !offline ? plan => {setCopy(fields(plan));setLocal(false);} : undefined}
    switchList={cloud ? ()=>setLocal(!local) : undefined}/>;
}

function PlanList({space, account, offline, switchList, requestAccess, keepLocal, initialDraft, copyToAccount}: {
  space:string;account:boolean;offline:boolean;switchList?:()=>void;requestAccess?:()=>void;keepLocal:()=>void;
  initialDraft?: Draft;copyToAccount?:(plan:Plan)=>void;
}) {
  const root=account?"account":"/spaces/"+encodeURIComponent(space);
  useUiLanguage();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Plan | "new" | null>(initialDraft ? "new" : null);
  const [draft, setDraft] = useState<Draft>(initialDraft || emptyDraft);
  const [copying, setCopying] = useState(!!initialDraft);
  const [filter, setFilter] = useState<"pending" | "completed" | "all">("pending");
  const [deleting, setDeleting] = useState("");
  const lock = useRef(false);
  const serial = useRef(0);
  const report = useCallback((failure: unknown) => {
    if ((failure as { status?: number })?.status === 401) { setPlans([]); setLoaded(false); }
    setError(message(failure));
  }, []);
  const load = useCallback(async (preserveError = false) => {
    if (offline || lock.current) return;
    const revision = ++serial.current;
    setLoading(true);
    try {
      const data = await planRequest<{ plans: Plan[] }>(root+"/plans");
      if (revision === serial.current) { setPlans(data.plans); setLoaded(true); if (!preserveError) setError(""); }
    } catch (failure) { if (revision === serial.current) report(failure); }
    finally { if (revision === serial.current) setLoading(false); }
  }, [offline, report, root]);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { ++serial.current; window.removeEventListener("focus", refresh); window.removeEventListener("online", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  // Two visible windows should converge without a focus change. Wait for
  // a settled read and never replace an open draft or a failed operation.
  useEffect(() => {
    if (!account||offline || loading || !loaded || busy || error || editor || deleting) return;
    const timer=window.setInterval(()=>{
      if (document.visibilityState==="visible") void load();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [account, offline, loaded, loading, busy, error, editor, deleting, load]);
  function open(plan: Plan | "new") { if (!account) keepLocal();setCopying(false);setEditor(plan); setDraft(plan === "new" ? emptyDraft() : fields(plan)); setError(""); setDeleting(""); }
  async function mutate(path: string, method: string, body?: unknown, closeEditor = false) {
    if (offline || lock.current) return;
    lock.current = true; ++serial.current; setBusy(true); setLoading(false); setError("");
    let success = false;
    try {
      const result = await planRequest<{ plan?: Plan }>(root+path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      if (result.plan) setPlans(items => [result.plan!, ...items.filter(item => item.id !== result.plan!.id)]);
      else setPlans(items => items.filter(item => !path.startsWith("/plans/" + item.id + "?")));
      setDeleting(""); if (closeEditor) setEditor(null); success = true;
    } catch (failure) { report(failure); }
    finally { lock.current = false; setBusy(false); }
    // Reload after failures too: another device may have changed or deleted the item.
    await load(!success);
    return success;
  }
  const pending = plans.filter(plan => !plan.completed).length;
  const today = new Date();
  const day = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  const visible = plans.filter(plan => filter === "all" || plan.completed === (filter === "completed")).sort((a, b) => Number(a.completed) - Number(b.completed) || Number(b.priority === "important") - Number(a.priority === "important") || (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  return <section className="personal-plans" aria-label={t("未来计划")}>
    <header className="plans-heading"><div><span>PERSONAL PLANS</span><h2>{t("未来计划")}</h2>{switchList&&<button className="lc-text" disabled={busy||!!editor} onClick={switchList}
      title={t(account?"查看本机原有计划":"查看账号计划")}>{t(account?"账号计划 ▾":"本机计划 ▾")}</button>}
      {requestAccess && <button type="button" className="lc-text" disabled={busy||!!editor} onClick={requestAccess}>{t("启用账号计划")}</button>}
    </div><ClipboardList size={23} /></header>
    <div className="plans-toolbar"><span>{loaded ? <><strong>{pending}</strong> {t("项待办 ·")}{plans.length - pending} {t("项已完成")}</> : t("安排接下来要做的事")}</span><button className="plans-add" disabled={offline || busy || !!editor} onClick={() => open("new")}><Plus size={16} />{t("新建计划")}</button></div>
    {offline && <p className="plans-hint" role="status">{t("联网后可继续编辑账号计划。")}</p>}
    {error && <div className="plans-error" role="alert">{error}<button disabled={offline || busy || loading} onClick={() => { setError(""); void load(); }}>{t("重试")}</button></div>}
    {editor && <form className="plans-form" onSubmit={event => { event.preventDefault(); if (!draft.title.trim()) return; void mutate(editor === "new" ? "/plans" : "/plans/" + editor.id, editor === "new" ? "POST" : "PUT", editor === "new" ? draft : { ...draft, version: editor.version }, true); }}>
      <div className="plans-form-heading"><strong>{editor === "new" ? t("新建计划") : t("编辑计划")}</strong><button type="button" aria-label={t("关闭计划编辑")} disabled={busy} onClick={() => setEditor(null)}><X size={18} /></button></div>
      {copying && <p className="plans-hint">{t("保存后在账号中新建一条计划。本机原件保留，后续分别编辑。")}</p>}
      <label>{t("主要事宜")}<input autoFocus required maxLength={200} value={draft.title} disabled={busy || offline} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder={t("例如：完成项目方案初稿")} /></label>
      <div className="plans-fields"><label>{t("截止日期")}<input type="date" min="1000-01-01" max="9999-12-31" value={draft.due_date || ""} disabled={busy || offline} onChange={event => setDraft({ ...draft, due_date: event.target.value || null })} /></label><label>{t("重要程度")}<select value={draft.priority} disabled={busy || offline} onChange={event => setDraft({ ...draft, priority: event.target.value as Draft["priority"] })}><option value="normal">{t("普通")}</option><option value="important">{t("重要")}</option></select></label></div>
      <label>{t("备注")}<textarea rows={2} maxLength={2000} value={draft.notes} disabled={busy || offline} onChange={event => setDraft({ ...draft, notes: event.target.value })} placeholder={t("记录关键步骤或补充说明（选填）")} /></label>
      <div className="plans-form-actions"><button type="button" disabled={busy} onClick={() => setEditor(null)}>{t("取消")}</button><button className="plans-add" disabled={busy || offline || !draft.title.trim()} type="submit"><Check size={16} />{busy ? t("保存中…") : t("保存计划")}</button></div>
    </form>}
    <div className="plans-filters" aria-label={t("筛选计划")}>{([["pending", t("待办")], ["completed", t("已完成")], ["all", t("全部")]] as const).map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}<button className="plans-refresh" aria-label={t("刷新计划")} disabled={offline || busy || loading} onClick={() => { setError(""); void load(); }}><RefreshCw size={15} /></button></div>
    {loading && !loaded ? <p className="plans-empty" role="status">{t("正在加载计划…")}</p> : !visible.length ? <div className="plans-empty"><ClipboardList size={28} /><strong>{offline && !loaded ? t("联网后查看未来计划") : !loaded && error ? t("计划暂不可用") : filter === "completed" ? t("还没有已完成的计划") : filter === "pending" && plans.length ? t("待办已全部完成") : t("从一件重要的事开始")}</strong></div> : <ul className="plans-list">{visible.map(plan => <li key={plan.id} className={plan.completed ? "is-completed" : ""}>
      <input className="plans-check" type="checkbox" checked={plan.completed} disabled={busy || offline} aria-label={(plan.completed ? t("恢复待办：") : t("完成计划：")) + plan.title} onChange={() => void mutate("/plans/" + plan.id, "PUT", { ...fields(plan), completed: !plan.completed, version: plan.version })} />
      <div className="plans-copy"><strong>{plan.title}</strong><div className="plans-meta">{plan.priority === "important" && <span className="plans-important">{t("重要")}</span>}{plan.due_date && <span className={!plan.completed && plan.due_date < day ? "plans-overdue" : ""}><CalendarDays size={13} />{plan.due_date}{!plan.completed && plan.due_date < day ? t(" · 已逾期") : ""}</span>}</div>{plan.notes && <p>{plan.notes}</p>}
      {deleting === plan.id && <div className="plans-delete-confirm"><span>{t("删除这条计划？")}</span><button disabled={busy || offline} onClick={() => void mutate("/plans/" + plan.id + "?version=" + plan.version, "DELETE")}>{t("确认删除")}</button><button disabled={busy} onClick={() => setDeleting("")}>{t("取消")}</button></div>}</div>
      <div className="plans-row-actions">
        {copyToAccount && <button type="button" disabled={busy||!!editor} aria-label={t("复制到账号：{0}",plan.title)}
          title={t("复制到账号")} onClick={()=>copyToAccount(plan)}><CloudUpload size={16}/></button>}
        <button disabled={busy || offline || !!editor} aria-label={t("编辑计划：") + plan.title} onClick={() => open(plan)}><Pencil size={16} /></button><button disabled={busy || offline} aria-label={t("删除计划：") + plan.title} onClick={() => setDeleting(plan.id)}><Trash2 size={16} /></button></div>
    </li>)}</ul>}
  </section>;
}
