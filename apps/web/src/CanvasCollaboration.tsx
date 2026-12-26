import { useEffect, useRef, useState } from "react";
import { api, post, session } from "./api";
import { readCanvasChanges } from "./canvasRequests";
import type { CanvasDetail } from "./types";
import { t } from "./i18n";
import "./canvasCollaboration.css";

export type CanvasCursor = { x: number; y: number };
export type CanvasPeer = { id: string; display_name: string; role: string; cursor?: CanvasCursor | null };
export class CanvasCursorStore {
  canvasId = "";
  private listeners = new Set<() => void>();
  private peers: CanvasPeer[] = [];
  local: { canvasId: string; cursor: CanvasCursor | null } | null = null;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  read = () => this.peers;
  publish(peers: CanvasPeer[]) {
    if (JSON.stringify(this.peers) === JSON.stringify(peers)) return;
    this.peers = peers; this.listeners.forEach(listener => listener());
  }
  point(canvasId: string, cursor: CanvasCursor | null) { this.local = { canvasId, cursor }; }
}
export type CollaborationState = { state: "connecting" | "online" | "offline" | "denied"; peers: CanvasPeer[]; canvasId?: string; cursors?: CanvasCursorStore; canEdit?: boolean; validateEdit?: () => Promise<boolean> };
export function useCanvasCollaboration(options: {
  canvasId?: string; teamId?: string; userId?: string;
  read: () => CanvasDetail | null; pending: () => boolean; receive: (detail: CanvasDetail) => boolean;
}) {
  const latest = useRef(options); latest.current = options;
  const activeToken = session.token;
  const [state, setState] = useState<CollaborationState>({ state: "connecting", peers: [] });
  const [cursors] = useState(() => new CanvasCursorStore());
  const editCheck = useRef<() => Promise<boolean>>(async () => false);
  useEffect(() => {
    const { canvasId, teamId, userId } = options;
    if (!canvasId || !userId) return;
    const token = session.token, client = crypto.randomUUID(), controller = new AbortController();
    cursors.canvasId = canvasId; cursors.publish([]);
    let running = false, reading = false, denied = false, checkingEdit = 0, lastRead = Date.now(), lastPresence = 0, presenceRequest = 0;
    let lastCursor = "", remoteMotionUntil = 0, teamVersion: number | undefined;
    let watchVersion: number | undefined;
    let watchAvailable = true, requested = 0, handled = 0, watchTimer = 0, retryTimer = 0, retryReadAfter = 0;
    let staged: { base: CanvasDetail; remote: CanvasDetail } | undefined;
    const localCursor = () => !document.hidden && cursors.local?.canvasId === canvasId ? cursors.local.cursor : null;
    const cursorKey = (cursor: CanvasCursor | null) => cursor ? `${cursor.x},${cursor.y}` : "";
    let editRequest: Promise<boolean> | null = null;
    const current = () => !controller.signal.aborted && session.token === token;
    const deny = () => {
      denied = true; cursors.publish([]); setState({ state: "denied", peers: [], canEdit: false });
    };
    const retryTick = () => {
      if (!retryTimer && current() && !denied) retryTimer = window.setTimeout(() => { retryTimer = 0; void tick(); }, 400);
    };
    const checkPresence = async () => {
      const request = ++presenceRequest;
      try {
        const cursor = localCursor();
        lastPresence = Date.now(); lastCursor = cursorKey(cursor);
        const presence = await post<{ peers: CanvasPeer[]; version?: number }>(`/canvases/${canvasId}/presence`, { client_id: client, cursor }, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
        if (!current() || denied || request !== presenceRequest) return false;
        const canEdit = ["owner", "admin", "editor"].includes(presence.peers.find(peer => peer.id === userId)?.role || "");
        teamVersion = presence.version;
        const previousCursors = cursors.read();
        cursors.publish(presence.peers.filter(peer => peer.id !== userId && peer.cursor));
        if (previousCursors !== cursors.read()) remoteMotionUntil = Date.now() + 1400;
        const peers = presence.peers.map(({ id, display_name, role }) => ({ id, display_name, role }));
        setState(previous => previous.state === "online" && previous.canEdit === canEdit && JSON.stringify(previous.peers) === JSON.stringify(peers) ? previous : { state: "online", peers, canEdit });
        return canEdit;
      } catch (error) {
        if (!current() || request !== presenceRequest) return false;
        denied = [401, 403, 404].includes(Number((error as { status?: number }).status));
        cursors.publish([]);
        setState(previous => ({ state: denied ? "denied" : "offline", peers: [], canEdit: denied ? false : previous.canEdit }));
        return false;
      }
    };
    editCheck.current = () => {
      if (!current() || denied) return Promise.resolve(false);
      if (editRequest) return editRequest;
      checkingEdit++;
      editRequest = (teamId ? checkPresence() : Promise.resolve(true)).finally(() => { checkingEdit--; editRequest = null; });
      return editRequest;
    };
    const tick = async () => {
      if (!current() || running || checkingEdit || denied) return;
      running = true;
      try {
        const now = Date.now();
        const activeCursor = !document.hidden && (cursorKey(localCursor()) !== lastCursor || now < remoteMotionUntil);
        if (teamId && (activeCursor || now - lastPresence >= 1750)) await checkPresence();
        if (!current() || denied) return;
        const before = latest.current.read();
        if (reading || before?.canvas.id !== canvasId || Date.now() < retryReadAfter) return;
        if (latest.current.pending()) { if (requested !== handled) retryTick(); return; }
        if (staged && staged.base !== before) staged = undefined;
        if (staged) {
          if (latest.current.receive(staged.remote)) { staged = undefined; retryTick(); return; }
          retryTick();
        }
        const known = staged?.remote ?? before;
        const changed = requested !== handled || (teamVersion !== undefined && teamVersion > known.canvas.version);
        // External library-card edits can change the ETag without advancing the project version.
        const interval = watchAvailable ? 30000 : 5000;
        if (Date.now() - lastRead < (changed ? 250 : interval)) { if (changed) retryTick(); return; }
        const stamp = requested;
        lastRead = Date.now(); reading = true;
        void readCanvasChanges(canvasId, AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]), known)
          .then(result => {
            if (!current() || latest.current.pending() || latest.current.read() !== before) return;
            handled = stamp;
            if (result.status === 200) {
              staged = latest.current.receive(result.data) ? undefined : { base: before, remote: result.data };
            }
            if (staged || requested !== handled) retryTick();
          }).catch(error => {
            if (current() && [401, 403, 404].includes(Number(error.status))) deny();
            else retryReadAfter = Date.now() + 5000;
          }).finally(() => { reading = false; });
      } catch (error) {
        if (!current()) return;
        denied = [401, 403, 404].includes(Number((error as { status?: number }).status));
        cursors.publish([]);
        setState(previous => ({ state: denied ? "denied" : "offline", peers: [], canEdit: denied ? false : previous.canEdit }));
      } finally { running = false; }
    };
    // A held request carries only a revision. Re-open from the last observed
    // version even if editing currently prevents applying the notified change.
    const watch = async () => {
      if (!current() || denied) return;
      const before = latest.current.read();
      if (!before || before.canvas.id !== canvasId) return;
      const after = watchVersion ?? before.canvas.version;
      let delay = 0;
      try {
        const update = await api<{ changed: boolean; version: number }>(`/canvases/${encodeURIComponent(canvasId)}/watch?after=${after}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]), cache: "no-store"
        });
        if (!current() || denied) return;
        if (!Number.isSafeInteger(update.version) || typeof update.changed !== "boolean") throw new Error("canvas_watch_unavailable");
        watchVersion = update.version;
        if (!watchAvailable || update.changed) { requested++; void tick(); }
        watchAvailable = true;
      } catch (error) {
        if (!current() || denied) return;
        const { status, code } = error as { status?: number; code?: string };
        if (status === 401 || status === 403 || code === "canvas_not_found") { deny(); return; }
        // Older deployments and interrupted connections retain conditional reads.
        watchAvailable = false; delay = 15000;
      }
      if (current() && !denied) watchTimer = window.setTimeout(watch, delay);
    };
    setState({ state: "connecting", peers: [] }); void tick(); void watch();
    const timer = window.setInterval(() => void tick(), teamId ? 350 : 5000);
    const wake = () => { if (!document.hidden) { requested++; retryReadAfter = 0; } lastPresence = 0; void tick(); };
    window.addEventListener("online", wake); window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      editCheck.current = async () => false;
      controller.abort(); window.clearInterval(timer); window.clearTimeout(watchTimer); window.clearTimeout(retryTimer);
      window.removeEventListener("online", wake); window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake); cursors.publish([]); cursors.local = null;
      if (teamId && session.token === token) void post(`/canvases/${canvasId}/presence`, { client_id: client, leave: true }, { keepalive: true }).catch(() => {});
    };
  }, [options.canvasId, options.teamId, options.userId, activeToken]);
  return { ...state, canvasId: options.canvasId, cursors, validateEdit: () => editCheck.current() };
}

export function CanvasCollaborators({ value }: { value?: CollaborationState }) {
  if (!value) return null;
  return <section className={`canvas-collaborators is-${value.state}`} role="status" aria-label={t("画布协作状态")}>
    <span>{value.state === "online" ? t("{0} 人在线", value.peers.length) : value.state === "denied" ? t("协作权限已失效，请重新进入") : value.state === "offline" ? t("连接中断，正在重连") : t("正在连接协作")}</span>
    {value.peers.slice(0, 8).map(peer => <span className="canvas-collaborator" key={peer.id} title={`${peer.display_name}${peer.role === "viewer" ? " · " + t("只读") : ""}`} aria-label={peer.display_name}>
      {Array.from(peer.display_name || "?")[0]}
    </span>)}
    {value.peers.length > 8 && <span>+{value.peers.length - 8}</span>}
  </section>;
}
