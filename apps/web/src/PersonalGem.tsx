import {SpeakerGem} from "./agentMarks";
import {connectionSpeaker} from "./conversationMarks";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Check, Gem, Hexagon, LoaderCircle, Plus, RefreshCw, X } from "lucide-react";
import {agentNumber,agentLabel,agentConnectionColor} from "./canvasAgentIdentity";
import { api, post, session } from "./api";
import { t, intlLocale, useUiLanguage } from "./i18n";
import { render } from "./personalGemArt";
import { gemPersonality, type CanvasGemRow, type CardGem, type CollectedGem, type GemScale, type GemSnapshot, type PersonalGem } from "./personalGemTypes";
import { personalGemPortrait } from "./personalGemPortrait";
import "./personalGem.css";

const gemNames = { cognitive: "星河紫", social_altruistic: "暮莓红", instrumental: "潮汐青", prestige: "日光金" };
const scaleLabels = { personality: "人格量表", learning: "学习取向量表", work_orientation: "工作取向量表" };
const collectionEvent = "cg-gem-collection-changed";

function announceCollectionChange(identity: string) {
  window.dispatchEvent(new CustomEvent(collectionEvent, { detail: identity }));
}

function useCollectionRevision(identity: string) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const changed = (event: Event) => { if ((event as CustomEvent<string>).detail === identity) setRevision(value => value + 1); };
    window.addEventListener(collectionEvent, changed);
    return () => window.removeEventListener(collectionEvent, changed);
  }, [identity]);
  return revision;
}

export function GemArtwork({ gem, size = 48 }: { gem?: GemSnapshot | null; size?: number }) {
  const id = useId();
  const svg = useMemo(() => gem?.ready && gem.appearance ? render({ work: gem.appearance.work, mode: gem.appearance.mode, personality: gemPersonality(gem.appearance), level: gem.activity.level }, size, `personal-gem-${id}`) : "", [gem, size, id]);
  // The renderer only accepts discrete, validated appearance parameters; user text is never markup.
  return svg ? <span className="personal-gem-art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} /> : <Hexagon aria-hidden="true" className="gem-placeholder" size={size} strokeWidth={1.5} strokeDasharray="3 2.5" />;
}

export function PersonalGemPreview({gem}:{gem:GemSnapshot}) {
  if(!gem.ready || !gem.appearance)return null;
  return <div className="personal-gem-content">
      <div className="personal-gem-large" role="img" aria-label={t("你的个性宝石")}><GemArtwork gem={gem} size={160} /></div>
      <div className="personal-gem-description"><strong>{t(gemNames[gem.appearance.work])}</strong><p className="personal-gem-portrait">{personalGemPortrait(gem.appearance)}</p></div>
    </div>;
}

export function PersonalGemPanel({ revision = "", onQuestionnaire, onOpenBackground, onRequestFriend }: { revision?: string; onQuestionnaire?: (type: GemScale) => void; onOpenBackground?: () => void; onRequestFriend?: (id: string) => void }) {
  useUiLanguage();
  const [gem, setGem] = useState<PersonalGem | null>(null);
  const [anonymous, setAnonymous] = useState(false), [preferenceSaving, setPreferenceSaving] = useState(false), [preferenceError, setPreferenceError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const identity = session.token;
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    setLoading(true); setError(false); setGem(null); setPreferenceError(false); setPreferenceSaving(false);
    api<{ gem: PersonalGem; preferences?: { anonymous: boolean } }>("/gem", { signal: controller.signal }).then(data => { if (active) { setGem(data.gem); setAnonymous(!!data.preferences?.anonymous); } }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [identity, revision, reload]);
  async function savePreference(value: boolean) {
    if (preferenceSaving) return;
    setPreferenceSaving(true); setPreferenceError(false);
    try {
      const result = await post<{ preferences: { anonymous: boolean } }>("/gem/preferences", { anonymous: value });
      if (session.token !== identity) return;
      setAnonymous(result.preferences.anonymous); announceCollectionChange(identity);
    } catch { if (session.token === identity) setPreferenceError(true); }
    finally { if (session.token === identity) setPreferenceSaving(false); }
  }
  return <><section className="personal-gem-panel" aria-label={t("个性宝石")}>
    <div className="personal-gem-heading"><h2><Gem size={19} />{t("个性宝石")}</h2><button className="icon-button" type="button" disabled={loading} aria-label={t("刷新个性宝石")} onClick={() => setReload(value => value + 1)}>{loading ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}</button></div>
    {loading ? <p role="status">{t("正在整理你的宝石…")}</p> : error ? <p role="alert">{t("宝石暂时未能读取，请点击刷新重试。")}</p> : gem?.ready && gem.appearance ? <PersonalGemPreview gem={gem}/> : <div className="personal-gem-empty"><GemArtwork size={58}/><p>{t("你的宝石还在等待点亮。")}</p><div className="personal-gem-actions">{(gem?.missing || ["personality", "learning", "work_orientation"]).map(type => onQuestionnaire ? <button className="secondary-button inline compact" key={type} onClick={() => onQuestionnaire(type as GemScale)}>{t(scaleLabels[type as GemScale])}</button> : <span key={type}>{t(scaleLabels[type as GemScale])}</span>)}</div></div>}
    {!onQuestionnaire && <div className="gem-privacy-preference"><label><input type="checkbox" checked={anonymous} disabled={loading || error || preferenceSaving} onChange={event => void savePreference(event.target.checked)} />{t("匿名参与（不展示宝石）")}</label><small>{t("默认在保存团队卡片内容后留下宝石。匿名时隐藏你在团队卡片上的宝石，卡片归属和编辑记录仍保留。")}</small>{preferenceSaving && <small role="status">{t("正在保存…")}</small>}{preferenceError && <p role="alert">{t("设置未保存，请重试。")}</p>}</div>}
    {!onQuestionnaire && (onOpenBackground ? <button type="button" className="text-button personal-gem-library-link" onClick={onOpenBackground}>{t("前往个人背景卡")}</button> : <a className="text-button personal-gem-library-link" href="#cards-background">{t("前往个人背景卡")}</a>)}
  </section>{!onQuestionnaire && <GemCollection onRequestFriend={onRequestFriend} />}</>;
}

const CardGemContext = createContext<{ entries: Record<string, CardGem>; nodes: Record<string, CanvasGemRow>; teamId?: string; canvasId?: string }>({ entries: {}, nodes: {} });
export function TeamGemProvider({ teamId, cardIds = [], canvasId, nodeIds = [], revision, children }: { teamId?: string; cardIds?: string[]; canvasId?: string; nodeIds?: string[]; revision?: number; children: ReactNode }) {
  const [result, setResult] = useState<{ key: string; cards: Record<string, CardGem>; nodes: Record<string, CanvasGemRow> }>({ key: "", cards: {}, nodes: {} });
  const idsKey = JSON.stringify([...new Set((canvasId ? nodeIds : cardIds).filter(Boolean))].sort());
  const identity = session.token;
  const collectionRevision = useCollectionRevision(identity);
  const key = `${identity}:${teamId || ""}:${canvasId || ""}:${revision || 0}:${idsKey}`;
  useEffect(() => {
    if (!teamId || !identity) return;
    const ids = JSON.parse(idsKey) as string[];
    if (!ids.length) return;
    const controller = new AbortController(); let active = true;
    void (async () => {
      const entries: CardGem[] = [], nodes: CanvasGemRow[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const data = await post<{ cards: CardGem[]; nodes?: CanvasGemRow[] }>(canvasId ? "/gems/canvas" : "/gems/cards", canvasId ? { team_id: teamId, canvas_id: canvasId, node_ids: ids.slice(i, i + 200) } : { team_id: teamId, card_ids: ids.slice(i, i + 200) }, { signal: controller.signal });
        entries.push(...data.cards); nodes.push(...(data.nodes || []));
      }
      if (active) setResult({ key, cards: Object.fromEntries(entries.map(entry => [entry.node_id || entry.card_id, entry])), nodes: Object.fromEntries(nodes.map(node => [node.node_id, node])) });
    })().catch(() => { if (active) setResult({ key, cards: {}, nodes: {} }); });
    return () => { active = false; controller.abort(); };
  }, [teamId, canvasId, identity, idsKey, key, collectionRevision]);
  const gems = useMemo(() => ({
    entries: result.key === key ? result.cards : {},
    nodes: result.key === key ? result.nodes : {},
    teamId, canvasId
  }), [result, key, teamId, canvasId]);
  return <CardGemContext.Provider value={gems}>{children}</CardGemContext.Provider>;
}

export function TeamCardGem({ cardId, nodeId, gemEntry }: { cardId?: string; nodeId?: string; gemEntry?: CardGem }) {
  useUiLanguage();
  const { entries, teamId, canvasId } = useContext(CardGemContext);
  const sourceId = canvasId ? nodeId : cardId;
  const entry = gemEntry || (sourceId ? entries[sourceId] : undefined);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(false);
  const identity = session.token;
  const contextKey = `${identity}:${teamId}:${canvasId}:${sourceId}:${entry?.contributor.id}`;
  const currentKey = useRef(contextKey); currentKey.current = contextKey;
  useEffect(() => { setOpen(false); setSaving(false); setSaved(false); setError(false); }, [contextKey]);
  useEffect(() => { setSaved(!!entry?.collected); }, [entry?.collected, contextKey]);
  if (!entry) return null;
  const ready = entry.gem.ready && !!entry.gem.appearance;
  const name = entry.contributor.display_name || t("团队成员");
  const editor = entry.role === "editor";
  async function collect() {
    if (!teamId || !sourceId || !ready || saving || saved) return;
    setSaving(true); setError(false);
    try {
      await post("/gems/collection", canvasId ? { team_id: teamId, canvas_id: canvasId, node_id: nodeId, ...(gemEntry ? { contributor_id: gemEntry.contributor.id } : {}) } : { team_id: teamId, card_id: cardId });
      if (session.token !== identity || currentKey.current !== contextKey) return;
      setSaved(true); announceCollectionChange(identity);
    } catch { if (session.token === identity && currentKey.current === contextKey) setError(true); }
    finally { if (session.token === identity && currentKey.current === contextKey) setSaving(false); }
  }
  return <><button type="button" className="team-card-gem nodrag nopan" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setOpen(true); }} aria-label={t(editor ? "查看卡片编辑者：{0}" : canvasId ? "查看卡片来源者：{0}" : "查看卡片带入者：{0}", name)} data-gem-role={editor ? "editor" : "source"} title={t(editor ? "编辑者：{0}" : "来源：{0}", name)}><GemArtwork gem={entry.gem} size={34} /></button>{open && <GemDialog label={t(editor ? "卡片编辑者" : canvasId ? "卡片来源者" : "卡片带入者")} onClose={() => setOpen(false)}><GemArtwork gem={entry.gem} size={136} /><h2>{name}</h2><p className="personal-gem-portrait">{ready ? personalGemPortrait(entry.gem.appearance!) : t("这位成员的宝石还在等待点亮。")}</p><p>{t(editor ? "{0} 参与编辑了这张卡片。" : "这张卡片的来源者是 {0}。", name)}</p>{ready && !entry.is_self && <><button type="button" className="secondary-button inline" disabled={saving || saved} onClick={collect}>{saving ? <LoaderCircle size={16} className="spin" /> : saved ? <Check size={16} /> : <Plus size={16} />}{t(saved ? "已收入图鉴" : saving ? "正在收录…" : "收入图鉴")}</button><small>{t("在个性宝石设置中，留住这次相遇。")}</small></>}{error && <p role="alert">{t("暂时未能收录，请重试。")}</p>}<button className="text-button" onClick={() => setOpen(false)}>{t("返回卡片")}</button></GemDialog>}</>;
}

type AgentGemIdentity=import("@co-growth/contracts/graph").CanvasAgentIdentity;
function AgentCardGem({agent,role}:{agent:AgentGemIdentity;role:string}) {
  const [open,setOpen]=useState(false);
  const label=agentLabel(agent),number=agentNumber(agent);
  const person=connectionSpeaker(agent.id,agent.name,agent.display_no);
  return <><button type="button" className="team-card-gem canvas-agent-gem nodrag nopan" data-gem-role="agent" title={`${role} · ${label}`}
    aria-label={`${role} · ${label}`} onClick={e=>{e.stopPropagation();setOpen(true);}}><SpeakerGem person={person}/><bdi>{agent.name}</bdi><small>{number.replace(/^A-/,"")}</small></button>
    {open&&<GemDialog label={role} onClose={()=>setOpen(false)}><strong className="canvas-agent-portrait" style={{background:agentConnectionColor(agent.id,agent.display_no)}}><SpeakerGem person={person}/>{number}</strong>
      <h2>{agent.name}</h2><p>{role}</p><details><summary>{t("完整 Agent ID")}</summary><code>{agent.id}</code></details><button className="text-button" onClick={()=>setOpen(false)}>{t("返回卡片")}</button></GemDialog>}</>;
}
export function TeamCanvasGems({ nodeId,author,recipient }: { nodeId: string;author?:AgentGemIdentity;recipient?:AgentGemIdentity|null }) {
  useUiLanguage();
  const { nodes } = useContext(CardGemContext);
  const gems = nodes[nodeId]?.gems || [];
  if (!gems.length&&!author&&!recipient) return null;
  return <span className="canvas-node-gems nodrag nopan" data-has-agent={author || recipient ? "" : undefined} aria-label={t("卡片宝石")} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    {author&&<AgentCardGem agent={author} role={t(author.id===recipient?.id?"创建与接收 Agent":"创建卡片的 Agent")}/>}
    {recipient&&recipient.id!==author?.id&&<span aria-hidden="true">→</span>}
    {recipient&&recipient.id!==author?.id&&<AgentCardGem agent={recipient} role={t("指定接收 Agent")}/>}
    {gems.slice(0, 3).map(entry => <TeamCardGem key={entry.contributor.id} nodeId={nodeId} gemEntry={entry} />)}
  </span>;
}

function GemDialog({ label, children, onClose }: { label: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close.current(); }
      if (event.key !== "Tab") return;
      const buttons = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex="0"]') || []);
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); if (previous?.isConnected) previous.focus(); };
  }, []);
  return createPortal(<div className="confirm-backdrop" onMouseDown={onClose}><section ref={dialog} className="confirm-dialog personal-gem-source" role="dialog" aria-modal="true" aria-label={label} onMouseDown={event => event.stopPropagation()}><button className="icon-button personal-gem-close" aria-label={t("关闭")} onClick={onClose}><X size={18} /></button>{children}</section></div>, document.body);
}

function GemCollection({ onRequestFriend }: { onRequestFriend?: (id: string) => void }) {
  const identity = session.token;
  const revision = useCollectionRevision(identity);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ identity: string; gems: CollectedGem[] }>({ identity: "", gems: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<CollectedGem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  useEffect(() => { setSelected(null); setRemoveError(false); setRemoving(false); }, [identity]);
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    setLoading(true); setError(false);
    api<{ gems: CollectedGem[] }>("/gems/collection", { signal: controller.signal }).then(data => {
      if (active && session.token === identity) setResult({ identity, gems: data.gems });
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [identity, revision, reload]);
  const gems = result.identity === identity ? result.gems : [];
  async function remove() {
    if (!selected || removing) return;
    setRemoving(true); setRemoveError(false);
    try {
      await api(`/gems/collection/${encodeURIComponent(selected.contributor.id)}`, { method: "DELETE" });
      if (session.token !== identity) return;
      setResult(previous => ({ ...previous, gems: previous.gems.filter(item => item.contributor.id !== selected.contributor.id) }));
      setSelected(null); announceCollectionChange(identity);
    } catch { if (session.token === identity) setRemoveError(true); }
    finally { if (session.token === identity) setRemoving(false); }
  }
  return <section className="personal-gem-panel personal-gem-collection" aria-label={t("遇见的宝石")}>
    <div className="personal-gem-heading"><h2><BookOpen size={19} />{t("遇见的宝石")}{gems.length > 0 && <span className="gem-collection-count">{gems.length}</span>}</h2><button type="button" className="icon-button" aria-label={t("刷新宝石图鉴")} disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={16} className={loading ? "spin" : ""} /></button></div>
    <p className="gem-collection-intro">{t("把一路相遇的光，收进自己的图鉴。")}</p>
    {error ? <p role="alert">{t("图鉴暂时未能读取，请点击刷新重试。")}</p> : loading && !gems.length ? <p role="status">{t("正在翻开图鉴…")}</p> : gems.length ? <div className="gem-collection-grid">{gems.map(item => <button key={item.contributor.id} type="button" className="gem-collection-item" aria-label={t("查看 {0} 的宝石", item.contributor.display_name || t("团队成员"))} onClick={() => { setSelected(item); setRemoveError(false); }}><GemArtwork gem={item.gem} size={94} /><strong>{item.contributor.display_name || t("团队成员")}</strong></button>)}</div> : <div className="gem-collection-empty"><GemArtwork size={28} /><p>{t("下一次相遇，从一张团队卡片开始。")}</p><small>{t("点击团队卡片上的宝石，即可收入图鉴。")}</small></div>}
    {selected && result.identity === identity && <GemDialog label={t("遇见的宝石")} onClose={() => setSelected(null)}><GemArtwork gem={selected.gem} size={156} /><h2>{selected.contributor.display_name || t("团队成员")}</h2>{selected.gem.appearance && <p className="personal-gem-portrait">{personalGemPortrait(selected.gem.appearance)}</p>}<p>{t("相遇于 {0}", new Date(selected.collected_at).toLocaleDateString(intlLocale()))}</p><small>{t("留在这里的是相遇时的模样。")}</small>{onRequestFriend && <button type="button" className="primary-button inline" onClick={() => { const id=selected.contributor.id; setSelected(null); onRequestFriend(id); }}>{t("申请成为好友")}</button>}<button type="button" className="text-button" disabled={removing} onClick={remove}>{t(removing ? "正在移出…" : "移出图鉴")}</button>{removeError && <p role="alert">{t("暂时未能移出，请重试。")}</p>}</GemDialog>}
  </section>;
}
