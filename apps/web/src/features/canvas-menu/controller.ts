import type { CanvasMenuSnapshot, CanvasMenuTarget } from "./contracts";

export function createCanvasMenu() {
  let active = false;
  let snapshot: CanvasMenuSnapshot = { target: null, annotationColor: "#ffe58a", annotationNote: null };
  const listeners = new Set<() => void>();
  const emit = (next: CanvasMenuSnapshot) => { snapshot = next; listeners.forEach(listener => listener()); };
  return {
    get active() { return active; },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; },
    deactivate() { active = false; snapshot = { ...snapshot, target: null, annotationNote: null }; },
    replace(value: CanvasMenuTarget | null | ((current: CanvasMenuTarget | null) => CanvasMenuTarget | null)) {
      if (!active) return;
      const target = typeof value === "function" ? value(snapshot.target) : value;
      if (target === snapshot.target) return;
      emit({ ...snapshot, target, annotationNote: null });
    },
    color(value: string) { if (active) emit({ ...snapshot, annotationColor: value }); },
    note(value: string | null) { if (active) emit({ ...snapshot, annotationNote: value }); }
  };
}
