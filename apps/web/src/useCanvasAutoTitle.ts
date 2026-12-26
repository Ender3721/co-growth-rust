import { useEffect, useRef, useState } from "react";
import { post, session } from "./api";
import { presentationOf } from "./canvasPresentation";
import type { CanvasNode } from "./types";

export type AutoTitle = { request: string; status: "pending" | "done" | "manual" | "failed"; manual?: boolean; waitingForBody?: boolean };
export const newAutoTitle = (manual = false): AutoTitle => ({ request: crypto.randomUUID(), status: "pending", manual });
const preferenceKey = "cg.canvas.auto-title";

/** Persist only the job marker, never another copy of the body. Each completion is
 * checked against the live node, so drag/edit/delete/undo cannot restore stale data. */
export function useCanvasAutoTitle(options: {
  canvasId: string; canUseAi: boolean; nodes: CanvasNode[];
  editingNodeId?: string | null;
  save: () => Promise<boolean>;
  apply: (id: string, job: AutoTitle, title?: string) => void;
}) {
  const [enabled, setEnabled] = useState(() => { try { return localStorage.getItem(preferenceKey) !== "false"; } catch { return true; } });
  const latest = useRef({ ...options, enabled }); latest.current = { ...options, enabled };
  const token = session.token;
  useEffect(() => {
    let disposed = false, busy = false;
    const abort = new AbortController();
    const valid = (node: CanvasNode, request: string) => {
      const current = latest.current;
      const live = current.nodes.find(item => item.id === node.id);
      const job = presentationOf(live)?.autoTitle;
      return !disposed && current.canUseAi && session.token === token && live && !live.title.trim()
        && live.content === node.content && job?.request === request && job.status === "pending"
        && !(job.waitingForBody && current.editingNodeId === node.id)
        && (current.enabled || job.manual);
    };
    const tick = async () => {
      if (busy || disposed || !latest.current.canUseAi || session.token !== token) return;
      const node = latest.current.nodes.find(item => {
        const job = presentationOf(item)?.autoTitle;
        return !item.title.trim() && item.content.trim() && job?.status === "pending" && (latest.current.enabled || job.manual)
          && !(job.waitingForBody && latest.current.editingNodeId === item.id);
      });
      if (!node) return;
      const job = presentationOf(node)!.autoTitle!;
      busy = true;
      try {
        // An existing save may predate this paste. A second call flushes its successor.
        if (!await latest.current.save() || !valid(node, job.request)) return;
        if (!await latest.current.save() || !valid(node, job.request)) return;
        const result = await post<{ title: string }>("/auxiliary-metadata", { content: node.content }, { signal: abort.signal });
        if (!result.title?.trim()) throw new Error("empty_title");
        if (valid(node, job.request)) {
          latest.current.apply(node.id, { ...job, waitingForBody: false, status: "done" }, result.title.trim());
          await latest.current.save();
        }
      } catch {
        if (valid(node, job.request)) {
          latest.current.apply(node.id, { ...job, waitingForBody: false, status: "failed" });
          await latest.current.save();
        }
      } finally { busy = false; }
    };
    const interval = window.setInterval(() => { void tick(); }, 1500);
    return () => { disposed = true; abort.abort(); clearInterval(interval); };
  }, [options.canvasId, token]);
  return { enabled, toggle: () => setEnabled(value => {
    try { localStorage.setItem(preferenceKey, String(!value)); } catch { /* Use session preference. */ }
    return !value;
  }) };
}
