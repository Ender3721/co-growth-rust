import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { BundleDetail, BundlePreview, BundleSummary } from "@co-growth/contracts/trace-bundles";
import { api } from "./api";
import { t } from "./i18n";
import type { TraceImportResult } from "./TraceSquare";
import "./traceBundles.css";

type OpenImport = (result: TraceImportResult) => Promise<void>;
type RenderSnapshot = (snapshot: unknown) => ReactNode;
function createBundleId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function useMounted() {
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return live;
}
async function bundleApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController(), abort = () => controller.abort();
  if (options.signal?.aborted) abort(); else options.signal?.addEventListener("abort", abort, {once: true});
  const timer = setTimeout(abort, 45000);
  try { return await api<T>(path, {...options, signal: controller.signal}); }
  finally { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); }
}
const messages: Record<string, string> = {
  bundle_unavailable: "知识包已关闭或不存在。", bundle_locked: "口令已更新，请重新解锁。",
  bundle_passphrase_invalid: "口令不正确。", bundle_try_later: "尝试次数过多，请15分钟后重试。",
  bundle_changed: "知识包已更新，请刷新后重试。", bundle_view_disabled: "创建者未开放持续查看。",
  bundle_copy_disabled: "创建者未开放保存副本。", bundle_source_unavailable: "原画布已删除或包含已上锁的内容，暂不可用。",
  bundle_passphrase_required: "请设置至少8位共享口令。", bundle_limit: "知识包数量或总容量已达上限。",
  bundle_too_large: "知识包超过100 MB，请减少画布或附件。", trace_preview_changed: "原画布已变化，请重新预览后发布。",
  trace_source_unavailable: "原画布已删除或不属于你的个人空间。", trace_no_public_content: "移除隐私内容后没有可分享的内容。",
  trace_import_deleted: "你保存的副本已删除，请到个人空间检查。", storage_quota_exceeded: "个人空间存储额度不足。",
  canvas_limit_exceeded: "个人画布数量已达上限。", request_timeout: "请求超时，请刷新确认结果后重试。"
};
function message(error: unknown) { return t(messages[error instanceof Error ? error.message : ""] || "操作失败，请重试。"); }
function Dialog({title, onClose, children, footer, busy = false}: {title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; busy?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!, opener = document.activeElement as HTMLElement | null; dialog.showModal(); return () => { dialog.close(); if (opener?.isConnected) opener.focus({preventScroll: true}); }; }, []);
  return <dialog ref={ref} className="trace-dialog bundle-dialog" aria-label={title} onCancel={event => {event.preventDefault(); if (!busy) onClose();}}>
    <header><h2>{title}</h2><button className="icon-button" disabled={busy} aria-label={t("关闭")} onClick={onClose}><X size={20}/></button></header>
    <div className="trace-dialog-body">{children}</div>{footer && <footer>{footer}</footer>}
  </dialog>;
}
function Permissions({value, onChange, disabled = false}: {value: BundleSummary["permissions"]; onChange: (value: BundleSummary["permissions"]) => void; disabled?: boolean}) {
  return <fieldset className="bundle-permissions" disabled={disabled}><legend>{t("开放权限")}</legend>
    <label><input type="checkbox" checked={value.view} onChange={event => onChange({...value, view: event.target.checked})}/>{t("持续查看发布内容")}</label>
    <label><input type="checkbox" checked={value.copy} onChange={event => onChange({...value, copy: event.target.checked})}/>{t("保存独立副本")}</label>
  </fieldset>;
}
function PublishBundle({existing, onClose, onSaved, renderSnapshot}: {existing?: BundleDetail; onClose: () => void; onSaved: () => void; renderSnapshot: RenderSnapshot}) {
  const [creationId] = useState(createBundleId);
  const [sources, setSources] = useState<Array<{id: string; title: string}>>([]), [selected, setSelected] = useState<string[]>(existing?.sources || []);
  const [title, setTitle] = useState(existing?.bundle.title || ""), [introduction, setIntroduction] = useState(existing?.bundle.introduction || "");
  const [passphrase, setPassphrase] = useState(""), [permissions, setPermissions] = useState(existing?.bundle.permissions || {view: true, copy: false});
  const [preview, setPreview] = useState<BundlePreview | null>(null), [previewIndex, setPreviewIndex] = useState(0), [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [retry, setRetry] = useState(0), [loading, setLoading] = useState(true);
  const live = useMounted();
  useEffect(() => { const controller = new AbortController(); setLoading(true);
    void bundleApi<{sources: Array<{id: string; title: string}>}>("/traces/sources?kind=canvas", {signal: controller.signal})
      .then(value => {if (!controller.signal.aborted) setSources(value.sources);}).catch(error => {if (!controller.signal.aborted) setError(message(error));})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);}); return () => controller.abort(); }, [retry]);
  async function prepare() {
    if (busy || !selected.length) return;
    setBusy(true); setError(""); setPreview(null); setConsent(false);
    try { const result = await bundleApi<BundlePreview>("/trace-bundles/preview", {method: "POST", body: JSON.stringify({sources: selected})}); if (live.current) {setPreview(result); setPreviewIndex(0);} }
    catch (error) {if (live.current) setError(message(error));} finally {if (live.current) setBusy(false);}
  }
  async function save() {
    if (!preview || !consent || busy) return; setBusy(true); setError("");
    try { await bundleApi(existing ? `/trace-bundles/${existing.bundle.id}` : "/trace-bundles", {method: existing ? "PUT" : "POST", body: JSON.stringify({title, introduction, sources: selected, hash: preview.hash, confirmed: true, permissions, ...(passphrase ? {passphrase} : {}), ...(existing ? {version: existing.bundle.version} : {creation_id: creationId})})}); if (live.current) onSaved(); }
    catch (error) {if (live.current) {setError(message(error)); if (error instanceof Error && error.message === "trace_preview_changed") {setPreview(null);setConsent(false);}}} finally {if (live.current) setBusy(false);}
  }
  const valid = title.trim() && (permissions.view || permissions.copy) && (passphrase.length >= 8 || (existing && !passphrase));
  const sourceOptions = [...sources.map(source => ({...source, available: true})), ...(existing?.items || [])
    .filter(item => !sources.some(source => source.id === item.id)).map(item => ({...item, available: false}))];
  return <Dialog title={t(existing ? "更新知识包" : "创建知识包")} onClose={onClose} busy={busy} footer={<>
    <span>{t("只有持有口令并登录的用户可以解锁。")}</span>
    {preview ? <button className="primary-button" disabled={busy || !valid || !consent} onClick={() => void save()}>{t("确认发布知识包")}</button>
      : <button className="primary-button" disabled={busy || !valid || !selected.length || loading} onClick={() => void prepare()}>{t("预览分享内容")}</button>}
  </>}>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="bundle-form"><label>{t("知识包名称")}<input maxLength={120} disabled={busy} value={title} onChange={event => setTitle(event.target.value)}/></label>
      <label>{t("分享说明（选填）")}<textarea maxLength={600} rows={2} disabled={busy} value={introduction} onChange={event => setIntroduction(event.target.value)}/></label>
      <label>{t(existing ? "新口令（留空保留）" : "共享口令（至少8位）")}<input type="password" autoComplete="new-password" maxLength={128} disabled={busy} value={passphrase} onChange={event => setPassphrase(event.target.value)}/></label>
      <Permissions value={permissions} onChange={setPermissions} disabled={busy}/></div>
    <p className="trace-hint">{t("持续查看跟随你确认发布的更新；个人原稿修改不会自动公开。已保存的独立副本由对方维护。")}</p>
    {!preview ? <><h3>{t("选择画布（最多20张）")}</h3>{loading ? <p role="status">{t("加载中…")}</p> : <div className="bundle-source-list">{sourceOptions.map(source => <label key={source.id}><input type="checkbox" disabled={busy || (!selected.includes(source.id) && (!source.available || selected.length >= 20))} checked={selected.includes(source.id)} onChange={event => setSelected(items => event.target.checked && source.available ? [...items, source.id] : items.filter(id => id !== source.id))}/><span>{source.title || t("未命名画布")}{!source.available && ` · ${t("暂不可用")}`}</span></label>)}</div>}{!loading && !sources.length && <p>{t("没有可分享的个人画布。")}</p>}{error && <button className="secondary-button" onClick={() => {setError(""); setRetry(value => value + 1);}}>{t("重试")}</button>}</>
      : <><div className="bundle-preview-controls"><label>{t("预览画布")}<select aria-label={t("预览画布")} disabled={busy} value={previewIndex} onChange={event => setPreviewIndex(Number(event.target.value))}>{preview.items.map((item, index) => <option key={item.id} value={index}>{item.title}</option>)}</select></label><button className="secondary-button" disabled={busy} onClick={() => {setPreview(null); setConsent(false);}}>{t("重新选择")}</button></div>
        <p role="status">{t("已移除 {0} 张隐私或关联卡片。", preview.items.reduce((sum, item) => sum + item.privacy.removed_nodes, 0))}</p>
        {renderSnapshot(preview.items[previewIndex].snapshot)}
        <label className="trace-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)}/><span>{t("我已检查全部画布的正文和附件，同意按以上权限分享；关闭知识包或更换口令不会删除他人已保存的副本。")}</span></label>
      </>}
  </Dialog>;
}
function ReadBundle({id, onClose, onChanged, onEdit, onOpenImport, renderSnapshot}: {id: string; onClose: () => void; onChanged: () => void; onEdit: (value: BundleDetail) => void; onOpenImport: OpenImport; renderSnapshot: RenderSnapshot}) {
  const [data, setData] = useState<BundleDetail | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(""), [snapshot, setSnapshot] = useState<unknown>(null), [copy, setCopy] = useState<TraceImportResult | null>(null);
  const [permissions, setPermissions] = useState({view: true, copy: false}), [active, setActive] = useState(true), [passphrase, setPassphrase] = useState("");
  const serial = useRef(0); useEffect(() => () => {serial.current++;}, []);
  useEffect(() => {const controller = new AbortController(); setData(null); setSnapshot(null); setSelected(""); setCopy(null); setBusy(false); setError("");
    void bundleApi<BundleDetail>(`/trace-bundles/${id}`, {signal: controller.signal}).then(value => {if (!controller.signal.aborted) {setData(value);setPermissions(value.bundle.permissions);setActive(value.bundle.active);}}).catch(error => {if (!controller.signal.aborted) setError(message(error));});
    return () => {controller.abort();serial.current++;};}, [id, revision]);
  async function choose(source: string) {
    const current = ++serial.current; setSelected(source); setSnapshot(null); setCopy(null); setError("");
    if (!data?.bundle.permissions.view && !data?.bundle.mine) return;
    setBusy(true); try {const value = await bundleApi<{snapshot: unknown}>(`/trace-bundles/${id}/items/${source}`);if (serial.current === current) setSnapshot(value.snapshot);}
    catch (error) {if (serial.current === current) setError(message(error));} finally {if (serial.current === current) setBusy(false);}
  }
  async function saveCopy() {
    if (!data || !selected || busy) return; setBusy(true); setError(""); const current = serial.current;
    try {if (copy) await onOpenImport(copy); else {const result = await bundleApi<TraceImportResult>(`/trace-bundles/${id}/items/${selected}/import`, {method: "POST", body: JSON.stringify({version: data.bundle.version})});if (serial.current === current) setCopy(result);}}
    catch (error) {if (serial.current === current) setError(message(error));} finally {if (serial.current === current) setBusy(false);}
  }
  async function manage() {
    if (!data || busy) return;setBusy(true);setError(""); const current = serial.current;
    try {await bundleApi(`/trace-bundles/${id}`, {method: "PATCH", body: JSON.stringify({version: data.bundle.version, permissions, active, ...(passphrase ? {passphrase} : {})})});if (serial.current === current) {setPassphrase("");onChanged();setRevision(value => value + 1);}}
    catch (error) {if (serial.current === current) setError(message(error));} finally {if (serial.current === current) setBusy(false);}
  }
  return <Dialog title={data?.bundle.title || t("知识包")} onClose={onClose} busy={busy} footer={selected && (data?.bundle.permissions.copy || data?.bundle.mine) ? <><span>{copy ? t("已保存独立副本，可自行编辑。") : t("保存后与原知识包独立维护。")}</span><button className="primary-button" disabled={busy} onClick={() => void saveCopy()}>{t(copy ? "打开我的副本" : "保存独立副本")}</button></> : undefined}>
    {error && <p role="alert" className="form-error">{error}<button className="secondary-button" onClick={() => {setError("");setRevision(value => value + 1);}}>{t("刷新")}</button></p>}
    {!data ? !error && <p role="status">{t("加载中…")}</p> : <><p>{data.bundle.introduction}</p><p className="trace-byline">{data.bundle.author}</p>
      {data.bundle.mine && <details className="bundle-manage"><summary>{t("管理知识包")}</summary><p>{t("把知识包编号和口令发给需要访问的人。更换口令后，所有用户需要重新解锁。")}</p>
        <label>{t("知识包编号")}<input readOnly value={data.bundle.id} onFocus={event => event.target.select()}/></label>
        <Permissions value={permissions} onChange={setPermissions} disabled={busy}/><label className="bundle-active"><input type="checkbox" disabled={busy} checked={active} onChange={event => setActive(event.target.checked)}/>{t("开放知识包")}</label>
        <label>{t("新口令（留空保留）")}<input type="password" disabled={busy} autoComplete="new-password" maxLength={128} value={passphrase} onChange={event => setPassphrase(event.target.value)}/></label>
        <div className="bundle-actions"><button className="primary-button" disabled={busy || (!!passphrase && passphrase.length < 8)} onClick={() => void manage()}>{t("保存访问设置")}</button><button className="secondary-button" disabled={busy} onClick={() => onEdit(data)}>{t("更新发布内容")}</button></div></details>}
      {!data.bundle.permissions.view && !data.bundle.mine && <p>{t("此知识包仅开放保存独立副本。")}</p>}
      <div className="bundle-items">{data.items.map(item => <button key={item.id} className="secondary-button" disabled={!item.available || busy} aria-pressed={selected === item.id} onClick={() => void choose(item.id)}>{item.title}{!item.available && ` · ${t("暂不可用")}`}</button>)}</div>
      {snapshot != null && renderSnapshot(snapshot)}{busy && <p role="status">{t("处理中…")}</p>}
    </>}
  </Dialog>;
}
export function TraceBundles({onClose, onOpenImport, renderSnapshot}: {onClose: () => void; onOpenImport: OpenImport; renderSnapshot: RenderSnapshot}) {
  const live = useMounted();
  const [bundles, setBundles] = useState<BundleSummary[]>([]), [revision, setRevision] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [id, setId] = useState(""), [passphrase, setPassphrase] = useState(""), [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false), [editing, setEditing] = useState<BundleDetail | undefined>(), [reading, setReading] = useState("");
  useEffect(() => {const controller = new AbortController(); setLoading(true);
    void bundleApi<{bundles: BundleSummary[]}>("/trace-bundles", {signal: controller.signal}).then(value => {if (!controller.signal.aborted) setBundles(value.bundles);})
      .catch(error => {if (!controller.signal.aborted) setError(message(error));}).finally(() => {if (!controller.signal.aborted) setLoading(false);});return () => controller.abort();}, [revision]);
  async function unlock() {
    if (busy) return;setBusy(true);setError("");try {await bundleApi(`/trace-bundles/${encodeURIComponent(id.trim())}/unlock`, {method: "POST", body: JSON.stringify({passphrase})});if (live.current) {setPassphrase("");setReading(id.trim());setRevision(value => value + 1);}}
    catch (error) {if (live.current) setError(message(error));}finally {if (live.current) setBusy(false);}
  }
  return <><Dialog title={t("痕迹知识包")} onClose={onClose} busy={busy} footer={<button className="primary-button" disabled={busy} onClick={() => {setEditing(undefined);setCreating(true);}}>{t("创建知识包")}</button>}>
    <p>{t("把多张画布组织为知识包，使用共享口令邀请他人查看或保存副本。")}</p>
    <form className="bundle-unlock" onSubmit={event => {event.preventDefault();void unlock();}}><label>{t("知识包编号")}<input required disabled={busy} value={id} onChange={event => setId(event.target.value)} autoComplete="off"/></label><label>{t("共享口令")}<input required disabled={busy} type="password" autoComplete="off" maxLength={128} value={passphrase} onChange={event => setPassphrase(event.target.value)}/></label><button className="primary-button" disabled={busy || !id.trim() || !passphrase}>{t("解锁知识包")}</button></form>
    {error && <p role="alert" className="form-error">{error}<button className="secondary-button" onClick={() => {setError("");setRevision(value => value + 1);}}>{t("刷新")}</button></p>}
    {loading ? <p role="status">{t("加载中…")}</p> : <div className="bundle-list">{bundles.map(bundle => <button className="bundle-list-item" key={bundle.id} onClick={() => setReading(bundle.id)}><strong>{bundle.title}</strong><span>{bundle.mine ? t("我的知识包") : bundle.author} · {t("{0} 张画布", bundle.item_count)}{!bundle.active && ` · ${t("已关闭")}`}</span></button>)}{!bundles.length && <p>{t("还没有创建或解锁知识包。")}</p>}</div>}
  </Dialog>
    {reading && !creating && <ReadBundle id={reading} onClose={() => setReading("")} onChanged={() => setRevision(value => value + 1)} onEdit={value => {setEditing(value);setCreating(true);}} onOpenImport={onOpenImport} renderSnapshot={renderSnapshot}/>}
    {creating && <PublishBundle existing={editing} onClose={() => setCreating(false)} onSaved={() => {setCreating(false);setReading("");setRevision(value => value + 1);}} renderSnapshot={renderSnapshot}/>}
  </>;
}
