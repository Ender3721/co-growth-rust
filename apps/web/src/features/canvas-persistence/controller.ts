import { CANVAS_NODE_LIMIT, CANVAS_EDGE_LIMIT, type CanvasDetail, type CanvasDraft } from "../../types";
import { t, intlLocale } from "../../i18n";
import { migrateAnnotationObjects } from "../../canvasAnnotationObjects";
import { rebaseCanvasDraft, createCanvasHistoryRebaser, valueEqual } from "./merge";
import { stableCanvasEditorNodes, normalizePositions } from "./nodes";
import { canApplyCanvasRemoteUpdate } from "./remote";
import type { CanvasCheckpoint, CanvasSaveReason, CanvasPersistenceController, CanvasPersistenceOptions, CanvasPersistenceStatus } from "./contracts";

export const CANVAS_OPERATION_IDLE_MS = 750;
/** Owns history, dirty/saved revisions, the save slot, deferred merges and interaction guards. */
export function createCanvasPersistence(options: CanvasPersistenceOptions): CanvasPersistenceController {
  const ports = options.ports, now = options.now ?? Date.now;
  let base = options.detail, deferred: { remote: CanvasDetail; base: CanvasDetail } | null = null;
  let checkpoint: CanvasCheckpoint = { title: base.canvas.title, nodes: migrateAnnotationObjects(normalizePositions(base.nodes)), edges: base.edges, revision: 0, compactRestore: options.initialCompact };
  let undo: CanvasCheckpoint[] = [], redo: CanvasCheckpoint[] = [], revision = 0, savedRevision = 0;
  let status: CanvasPersistenceStatus = Object.freeze({ dirty: false, saving: false });
  let localMutation = false, composing = false, active = false, epoch = 0;
  let lastMutation = now(), lastSave = 0, pendingSave: Promise<boolean> | null = null;
  let historyTimer: ReturnType<typeof setTimeout> | null = null;
  const pointers = new Set<number>(), editors = new Map<string, () => void>(), listeners = new Set<() => void>();
  const cancellations = new Set<() => void>();
  const current = () => active && options.isCurrent();
  const publish = (patch: Partial<CanvasPersistenceStatus>) => {
    const next = { ...status, ...patch };
    if (next.dirty === status.dirty && next.saving === status.saving) return;
    status = Object.freeze(next); listeners.forEach(listener => listener());
  };
  const setDirty = (dirty: boolean) => { if (!current()) return; if (dirty) localMutation = true; publish({ dirty }); };
  const clearHistoryTimer = () => { if (historyTimer !== null) clearTimeout(historyTimer); historyTimer = null; };
  const matches = (draft: CanvasDraft) => checkpoint.title === draft.title && checkpoint.nodes === draft.nodes && checkpoint.edges === draft.edges;
  const commitHistory = () => {
    if (!current()) return;
    clearHistoryTimer(); const latest = ports().read(); if (matches(latest)) return;
    undo.push(checkpoint); if (undo.length > 60) undo.shift(); redo = [];
    checkpoint = { ...latest, revision: ++revision, compactRestore: ports().compact() };
    setDirty(revision !== savedRevision);
  };
  const flushEditors = () => {
    if (!current() || !editors.size) return;
    const commits = [...editors.values()]; ports().flush(() => { for (const commit of commits) { if (!current()) break; commit(); } });
  };
  const travel = (direction: "undo" | "redo") => {
    if (!current()) return;
    flushEditors(); commitHistory(); ports().endEditing(); if (!current()) return;
    const target = (direction === "undo" ? undo : redo).pop();
    if (!target) { ports().notice(t(direction === "undo" ? "没有可撤销的画布操作" : "没有可恢复的画布操作")); return; }
    (direction === "undo" ? redo : undo).push(checkpoint); checkpoint = target; lastMutation = now();
    ports().apply(target, direction); setDirty(target.revision !== savedRevision);
    if (current()) ports().notice(t(direction === "undo" ? "已撤销上一步画布操作" : "已恢复上一步画布操作"));
  };
  const validSize = (draft: CanvasDraft) => {
    if (draft.nodes.length <= CANVAS_NODE_LIMIT && draft.edges.length <= CANVAS_EDGE_LIMIT) return true;
    ports().error(t("当前画布超过保护上限（节点 {0}/{1}，关系 {2}/{3}）", draft.nodes.length, CANVAS_NODE_LIMIT.toLocaleString(intlLocale()), draft.edges.length, CANVAS_EDGE_LIMIT.toLocaleString(intlLocale())));
    return false;
  };
  // Logical cancellation releases waiters even if a transport ignores cancellation.
  const cancelled = Symbol("cancelled");
  const wait = async <T,>(promise: Promise<T>): Promise<T | typeof cancelled> => {
    let cancel!: () => void;
    const cancellation = new Promise<typeof cancelled>(resolve => { cancel = () => resolve(cancelled); });
    cancellations.add(cancel);
    try { return await Promise.race([promise, cancellation]); } finally { cancellations.delete(cancel); }
  };
  const applyTeamRemote = (remote: CanvasDetail, submittedBase?: CanvasDetail): boolean => {
    if (!current() || remote.canvas.id !== options.detail.canvas.id || remote.canvas.version < base.canvas.version) return false;
    if (composing || pointers.size || ports().environment().dragging) return false;
    flushEditors(); commitHistory(); if (!current()) return false;
    const latest = ports().read(), previousBase = submittedBase || base;
    const merged = rebaseCanvasDraft(previousBase, latest, remote);
    const nodes = stableCanvasEditorNodes(latest.nodes, migrateAnnotationObjects(normalizePositions(merged.nodes)));
    const edges = valueEqual(latest.edges, merged.edges) ? latest.edges : merged.edges;
    const next: CanvasCheckpoint = { ...merged, nodes, edges, revision: ++revision, compactRestore: ports().compact() };
    const changed = next.title !== remote.canvas.title || nodes !== stableCanvasEditorNodes(nodes, normalizePositions(remote.nodes)) || !valueEqual(next.edges, remote.edges);
    const rebase = createCanvasHistoryRebaser(previousBase, remote);
    const rebaseHistory = (item: CanvasCheckpoint): CanvasCheckpoint => ({ ...rebase(item), revision: item.revision, compactRestore: item.compactRestore });
    undo = undo.map(rebaseHistory); redo = redo.map(rebaseHistory);
    base = remote; deferred = null; checkpoint = next; savedRevision = changed ? -1 : next.revision;
    localMutation = changed;
    // Advance the acknowledged base/history without repainting unchanged nodes,
    // edges or mounted editors on a save receipt or repeated polling response.
    const visibleChanged = next.title !== latest.title || nodes !== latest.nodes || edges !== latest.edges;
    if (visibleChanged) ports().apply(next, "remote");
    if (!current()) return false;
    if (nodes !== latest.nodes) ports().collections(next.nodes); setDirty(changed);
    const previousIds = new Set(latest.nodes.map(node => node.id));
    if (current() && next.nodes.some(node => node.id.startsWith("conflict-") && !previousIds.has(node.id))) ports().notice(t("同一卡片有并发修改，另一份内容已保留为“并发副本”"));
    return true;
  };
  const save = (reason: CanvasSaveReason = "manual"): Promise<boolean> => {
    if (!current()) return Promise.resolve(false);
    const env = ports().environment();
    if (env.manualOnly && reason === "auto") return Promise.resolve(false);
    if (!env.canEdit) return Promise.resolve(!status.dirty);
    if (env.collaborative && deferred && !applyTeamRemote(deferred.remote, deferred.base)) return Promise.resolve(false);
    if (env.collaborative && composing) return Promise.resolve(false);
    const pending = ports().pending(), generation = epoch;
    const valid = () => current() && generation === epoch;
    if (pending.generations.length) {
      if (reason === "auto") return Promise.resolve(false);
      ports().notice(t("正在等待 AI 卡片生成完成后保存…"));
      return wait(Promise.allSettled(pending.generations)).then(async () => {
        await new Promise(resolve => setTimeout(resolve, 0)); return valid() ? save(reason) : false;
      });
    }
    if (pending.images.length) return wait(Promise.allSettled(pending.images)).then(() => valid() ? save(reason) : false);
    flushEditors(); commitHistory(); if (!valid()) return Promise.resolve(false);
    if (pendingSave) return pendingSave;
    if (!ports().save || (!status.dirty && !(env.manualOnly && reason === "manual"))) return Promise.resolve(true);
    const snapshot = checkpoint;
    if (!validSize(snapshot)) return Promise.resolve(false);
    const savePort = ports().save!;
    // Reserve the slot before publishing or invoking a reentrant save callback.
    let resolveSave!: (value: boolean) => void;
    const promise = new Promise<boolean>(resolve => { resolveSave = resolve; }); pendingSave = promise;
    publish({ saving: true });
    if (reason === "auto") lastSave = now();
    if (reason === "manual" && valid()) ports().notice("");
    void (async () => {
      try {
        if (!valid()) return false;
        const saved = await wait(savePort({ title: snapshot.title, nodes: snapshot.nodes, edges: snapshot.edges }));
        if (!valid() || !saved || saved === cancelled || saved.canvas.id !== options.detail.canvas.id) return false;
        lastSave = now();
        if (ports().environment().collaborative) {
          const submitted = { ...base, canvas: { ...base.canvas, title: snapshot.title }, nodes: snapshot.nodes, edges: snapshot.edges };
          if (!applyTeamRemote(saved, submitted)) deferred = { remote: saved, base: submitted };
        } else {
          if (saved.canvas.version >= base.canvas.version) base = saved;
          savedRevision = snapshot.revision;
          const latest = ports().read();
          const unchanged = checkpoint.revision === snapshot.revision && latest.title === snapshot.title && latest.nodes === snapshot.nodes && latest.edges === snapshot.edges && !editors.size && !ports().pending().generations.length;
          if (unchanged) {
            checkpoint = { title: saved.canvas.title, nodes: stableCanvasEditorNodes(latest.nodes, normalizePositions(saved.nodes)), edges: saved.edges, revision: snapshot.revision, compactRestore: snapshot.compactRestore };
            ports().apply(checkpoint, "saved"); setDirty(false);
          } else setDirty(true);
          if (!status.dirty) localMutation = false;
        }
        if (!valid()) return false;
        if (reason === "manual") ports().notice(env.manualOnly?t("文件已保存"):t("画布已保存"));
        if (valid()) ports().saved(saved.canvas.id);
        return true;
      } catch (error) { if (valid()) ports().error(error instanceof Error ? error.message : t("保存失败")); return false; }
      finally { if (pendingSave === promise) { pendingSave = null; publish({ saving: false }); } }
    })().then(resolveSave);
    return promise;
  };
  const flushBeforeExit = async () => {
    if (!current()) return false;
    const generation = epoch, valid = () => current() && generation === epoch;
    const pending = ports().pending();
    if (pending.images.length) await wait(Promise.allSettled(pending.images));
    if (!valid()) return false;
    const generations = ports().pending().generations;
    if (generations.length) {
      ports().notice(t("正在等待 {0} 张 AI 卡片生成完成…", generations.length));
      await wait(Promise.allSettled(generations)); await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!valid()) return false;
    flushEditors(); commitHistory();
    if (!ports().environment().canEdit && status.dirty) { ports().error("画布编辑权限已变化，未保存内容保留在当前页面；恢复权限后再保存。"); return false; }
    if (ports().backgroundSave) {
      if (!status.dirty) return true;
      if (!validSize(checkpoint)) return false;
      try { ports().backgroundSave!({ title: checkpoint.title, nodes: checkpoint.nodes, edges: checkpoint.edges }); return true; }
      catch (error) { if (valid()) ports().error(error instanceof Error ? error.message : t("保存失败")); return false; }
    }
    for (let attempt = 0; attempt < 3 && status.dirty && valid(); attempt++) if (!await (pendingSave ?? save("exit"))) return false;
    return valid() && !status.dirty;
  };
  const dispose = () => {
    active = false; epoch++; clearHistoryTimer();
    for (const cancel of cancellations) cancel(); cancellations.clear();
    pendingSave = null; pointers.clear(); composing = false; publish({ saving: false });
  };
  return {
    getSnapshot: () => status, checkpoint: () => checkpoint,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; epoch++; }, dispose, setDirty, commitHistory, flushEditors,
    markEditing() { if (current()) { localMutation = true; lastMutation = now(); publish({ dirty: true }); } },
    observeDraft() {
      if (!current()) return; clearHistoryTimer(); if (matches(ports().read())) return;
      lastMutation = now(); setDirty(true); historyTimer = setTimeout(commitHistory, CANVAS_OPERATION_IDLE_MS);
    },
    registerEditor(id, commit) { if (!current()) return; if (commit) editors.set(id, commit); else editors.delete(id); },
    undo: () => travel("undo"), redo: () => travel("redo"), save, flushBeforeExit,
    applyRemote(remote, acknowledged = false) {
      if (!current()) return false;
      const env = ports().environment();
      if (env.collaborative || remote.canvas.agent_bound) {
        if (pendingSave || env.backgroundPending && !acknowledged || deferred) return false;
        return applyTeamRemote(remote);
      }
      const latest = ports().read(), pending = ports().pending();
      if (!canApplyCanvasRemoteUpdate({ activeId: options.detail.canvas.id, incomingId: remote.canvas.id,
        currentVersion: Math.max(env.version, base.canvas.version), incomingVersion: remote.canvas.version,
        dirty: status.dirty || env.backgroundPending && !acknowledged, hasLocalMutation: localMutation,
        revision: checkpoint.revision, savedRevision, stateMatchesSnapshot: matches(latest), pendingEditor: editors.size > 0,
        pendingHistory: historyTimer !== null, busy: status.saving || Boolean(pendingSave) || env.busy || pending.images.length > 0 || pending.generations.length > 0,
        interacting: env.interacting || composing || pointers.size > 0 })) return false;
      const nodes = stableCanvasEditorNodes(latest.nodes, normalizePositions(remote.nodes));
      base = remote;
      if (remote.canvas.title === latest.title && nodes === latest.nodes && valueEqual(remote.edges, latest.edges)) return true;
      checkpoint = { title: remote.canvas.title, nodes: migrateAnnotationObjects(nodes), edges: remote.edges, revision: ++revision, compactRestore: ports().compact() };
      savedRevision = revision; undo = []; redo = [];
      ports().apply(checkpoint, "remote"); if (!current()) return false;
      ports().collections(remote.nodes); setDirty(false); return true;
    },
    tick() {
      if (!current() || (!status.dirty && !deferred)) return;
      const env = ports().environment(); if (!env.canEdit) return;
      if (env.collaborative && deferred && !pendingSave && !applyTeamRemote(deferred.remote, deferred.base)) return;
      if (composing || pointers.size) return;
      if (status.dirty && now() - lastMutation >= (env.collaborative ? 900 : 8000) && now() - lastSave >= (env.collaborative ? 1200 : 30000)) void save("auto");
    },
    shouldWarnOnUnload: () => current() && (status.dirty || Boolean(pendingSave) || ports().pending().images.length > 0 || ports().pending().generations.length > 0),
    isComposing: () => composing,
    interaction(kind, pointerId = 0) {
      if (!current()) return;
      if (kind === "pointer-down") pointers.add(pointerId);
      if (kind === "pointer-up") pointers.delete(pointerId);
      if (kind === "composition-start") { composing = true; localMutation = true; }
      if (kind === "composition-end") composing = false;
      if (kind === "draft") localMutation = true;
      if (kind === "blur") { pointers.clear(); composing = false; }
    }
  };
}
