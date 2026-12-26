import type { CanvasSelectionApi, CanvasSelectionChange, CanvasSelectionController, ExpandCanvasSelection } from "./contracts";

const snapshot = (ids: Iterable<string>): readonly string[] => Object.freeze([...new Set(ids)]);
const isSelection = (change: { type: string }): change is CanvasSelectionChange => change.type === "select"
  && "id" in change && typeof change.id === "string" && "selected" in change && typeof change.selected === "boolean";

/** Owns only selection and gesture state; it never reads or mutates canvas nodes. */
export function createCanvasSelectionController({ expandGroup = ids => ids }: { expandGroup?: ExpandCanvasSelection } = {}): CanvasSelectionController {
  let ids = snapshot([]), beforePointer = snapshot([]), additiveBaseline: Set<string> | null = null, active = true;
  const listeners = new Set<() => void>();
  function publish(next: Iterable<string>) {
    if (!active) return ids;
    const value = snapshot(next);
    if (value.length === ids.length && value.every((id, index) => id === ids[index])) return ids;
    ids = value;
    for (const listener of [...listeners]) listener();
    return ids;
  }
  function resetGesture() { beforePointer = snapshot([]); additiveBaseline = null; }
  function filter(keep: (id: string) => boolean) {
    if (!active) return ids;
    beforePointer = snapshot(beforePointer.filter(keep));
    if (additiveBaseline) additiveBaseline = new Set([...additiveBaseline].filter(keep));
    return publish(ids.filter(keep));
  }
  function clear() { if (active) resetGesture(); return publish([]); }
  function applyChanges<T extends { type: string }>(changes: readonly T[]): T[] {
    if (!active) return [...changes];
    const result = changes.map(change => isSelection(change) && !change.selected && additiveBaseline?.has(change.id)
      ? { ...change, selected: true } : change);
    const selections = result.filter((change): change is T & CanvasSelectionChange => isSelection(change));
    if (selections.length) {
      const next = new Set(ids);
      for (const change of selections) {
        for (const id of expandGroup([change.id])) {
          if (change.selected) next.add(id); else next.delete(id);
        }
      }
      publish([...new Set(expandGroup([...next]))].sort());
    }
    return result;
  }
  const api: CanvasSelectionApi = Object.freeze({
    get ids() { return ids; },
    get active() { return active; },
    replace: (next: Iterable<string>) => publish(next),
    remove: (removed: Iterable<string>) => { const excluded = new Set(removed); return filter(id => !excluded.has(id)); },
    retain: (retained: Iterable<string>) => { const allowed = new Set(retained); return filter(id => allowed.has(id)); },
    clear,
    selectGroup: (next: Iterable<string>) => active ? publish(expandGroup([...next])) : ids,
    beginPointer: ({ additive }: { additive: boolean }) => {
      if (!active) return;
      beforePointer = ids;
      additiveBaseline = additive ? new Set(ids) : null;
    },
    toggleFromPointer: (id: string) => {
      if (!active) return ids;
      const selected = new Set(beforePointer), remove = selected.has(id);
      for (const member of expandGroup([id])) { if (remove) selected.delete(member); else selected.add(member); }
      additiveBaseline = null;
      return publish(selected);
    },
    wasOnlyBeforePointer: (id: string) => active && beforePointer.length === 1 && beforePointer[0] === id,
    startMarquee: () => {
      if (!active || additiveBaseline !== null) return false;
      clear(); return true;
    },
    endGesture: () => { if (active) additiveBaseline = null; },
    applyChanges
  });
  return Object.freeze({
    api,
    getSnapshot: () => ids,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate: () => { active = true; },
    deactivate: () => { active = false; resetGesture(); }
  });
}
