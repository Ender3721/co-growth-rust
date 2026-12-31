import { loadCompactEngine, type CompactEngine } from "./compactEngine";
import { arrangeCanvasNodes, type ArrangementAction } from "../../canvasArrangement";
import { reorderCanvasLayers, type LayerAction } from "../../canvasLayers";
import { restoreCompactLayout, snapshotCompactLayout, type CompactLayoutSnapshot } from "../../canvasCompactLayout";
import { compactDirectorySpacing } from "../../compactDirectorySpacing";
import { layoutGeometry } from "../../guideLayout";
import { resizeCanvasCardLayout, type CanvasCardLayout } from "../../canvasCardLayout";
import { conciseOf } from "../../canvasPresentation";
import { t } from "../../i18n";
import type { CanvasLayoutPorts, LayoutSnapshot, CanvasCardBounds } from "./contracts";

export function createCanvasLayout(ports: CanvasLayoutPorts, initial?: CompactLayoutSnapshot, load = loadCompactEngine) {
  let pending = false;
  let active = false, epoch = 0, cancelFit: (() => void) | undefined;
  let state: LayoutSnapshot = { compact: initial, layouts: {}, resize: null };
  const listeners = new Set<() => void>();
  const emit = (next: LayoutSnapshot) => { state = next; listeners.forEach(listener => listener()); };
  const allowed = () => active && ports.read().canEdit;
  const scheduleFit = () => {
    cancelFit?.(); const version = epoch;
    const schedule = ports.schedule ?? (action => { let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(action); }); return () => cancelAnimationFrame(frame); });
    cancelFit = schedule(() => { if (active && version === epoch) ports.fit(); });
  };
  const replaceCompact = (value?: CompactLayoutSnapshot, persist = true) => {
    if (!active) return;
    if (pending) { pending = false; epoch++; }
    emit({ ...state, compact: value }); if (persist) ports.storeCompact(value);
  };
  const report = (id: string, layout: CanvasCardLayout) => {
    if (!active) return;
    const old = state.layouts[id];
    if (old?.normal === layout.normal && old?.compact === layout.compact && old?.body === layout.body && old?.compactOffset === layout.compactOffset) return;
    emit({ ...state, layouts: { ...state.layouts, [id]: layout } });
  };
  const arrange = (action: ArrangementAction | LayerAction, ids: readonly string[], layer = false) => {
    if (!allowed() || ids.some(id => ports.read().blocked.has(id))) return;
    ports.before(); if (!allowed()) return;
    const latest = ports.read();
    const next = layer ? reorderCanvasLayers(latest.nodes, [...ids], action as LayerAction)
      : arrangeCanvasNodes(latest.nodes, [...ids], action as ArrangementAction, ports.measured());
    ports.dismissMenu(); if (next === latest.nodes || !allowed()) return;
    ports.commit(next); ports.after();
  };
  // Only loading is asynchronous. Flush editors and read the current document in
  // one synchronous transaction, without holding history open during the import.
  function applyCompact(engine: CompactEngine) {
    ports.before();
    if (!allowed()) return;
    const latest = ports.read(), previous = state.compact;
    if (!latest.nodes.length) return;
    let nodes;
    try {
      nodes = engine(latest.nodes, latest.edges, previous ? undefined : ports.measured());
    } catch {
      ports.error(t("紧凑排列失败，请重试。"));
      return;
    }
    if (!allowed()) return;
    replaceCompact(previous ? undefined : snapshotCompactLayout(latest.nodes));
    if (!allowed()) return;
    ports.commit(nodes); ports.after();
    ports.notice(previous ? "已还原紧凑前的布局，保留内容修改和新增卡片" : "已紧凑排列，再次点击“紧凑”可还原原布局");
    scheduleFit();
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state,
    activate() { active = true; },
    deactivate() { active = false; pending = false; epoch++; cancelFit?.(); cancelFit = undefined; state = { ...state, resize: null }; },
    cancelResize() { if (state.resize) emit({ ...state, resize: null }); },
    replaceCompact, report,
    arrange: (action: ArrangementAction, ids: readonly string[]) => arrange(action, ids),
    layers: (action: LayerAction, ids: readonly string[]) => arrange(action, ids, true),
    async toggleCompact() {
      if (!allowed() || pending || !ports.read().nodes.length) return;
      const snapshot = state.compact;
      if (snapshot) return applyCompact(nodes => restoreCompactLayout(nodes, snapshot));
      const started = ports.read(), version = epoch;
      pending = true;
      const isCurrent = () => {
        if (version !== epoch || !allowed()) return false;
        const current = ports.read();
        return current.nodes === started.nodes && current.edges === started.edges;
      };
      let engine: CompactEngine;
      try {
        engine = await load();
      } catch {
        if (isCurrent()) ports.error(t("无法加载紧凑排列，请刷新后重试。"));
        return;
      } finally {
        if (version === epoch) pending = false;
      }
      if (isCurrent()) applyCompact(engine);
    },
    compactDirectory(id: string) {
      const environment = ports.read();
      if (!allowed() || environment.importing || environment.pending) return;
      ports.before(); if (!allowed()) return;
      try {
        const latest = ports.read();
        const geometry = layoutGeometry(latest.nodes, ports.measured(), new Set(latest.visible));
        const nodes = compactDirectorySpacing(latest.nodes, id, geometry);
        if (nodes === latest.nodes) { ports.notice(t("子目录间距已紧凑")); return; }
        ports.commit(nodes); ports.after(); ports.notice(t("已压缩子目录间距，保留内容与显示状态，可撤销"));
      } catch (error) { if (active) ports.error(error instanceof Error ? error.message : String(error)); }
    },
    startResize(id: string, bounds: CanvasCardBounds) {
      if (!allowed()) return;
      ports.before(); if (!allowed()) return;
      emit({ ...state, resize: { id, bounds, compact: ports.read().reading } }); ports.markEditing();
    },
    previewResize(id: string, bounds: CanvasCardBounds) {
      if (!allowed() || state.resize?.id !== id) return;
      emit({ ...state, resize: { ...state.resize, bounds } });
    },
    finishResize(id: string, bounds: CanvasCardBounds, layout: CanvasCardLayout | null) {
      const current = state.resize;
      if (!allowed() || !current || current.id !== id) return;
      // Consume once before invoking document callbacks; duplicate stop events are harmless.
      emit({ ...state, resize: null });
      if (!allowed()) return;
      if (!ports.read().nodes.some(node => node.id === id)) return;
      if (conciseOf(ports.read().nodes.find(node => node.id === id))) { ports.updateConcise(id, bounds); return; }
      const resized = layout ? resizeCanvasCardLayout(layout, bounds.height, current.compact) : null;
      if (resized) report(id, resized);
      if (!allowed()) return;
      ports.update(id, { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(resized?.normal ?? bounds.height) });
      ports.markEditing();
    }
  };
}
