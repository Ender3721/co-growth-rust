import { useLayoutEffect, useSyncExternalStore } from "react";
import { api, session } from "./api";

type Preferences = { enabled: boolean; percent: number; answered: boolean };
type Patch = Partial<Omit<Preferences, "answered">> & { answered?: true };
type Reply = Omit<Preferences, "enabled"> & {user_id:string; enabled:boolean | null};
const legacyKey = "cg.canvas.overview-titles";
const guestPercent = "cg.canvas.overview-percent";
function guestPreferences(): Preferences {
  try {
    return {enabled:localStorage.getItem(legacyKey) !== "false",
      percent:Math.max(5, Math.min(100, Number(localStorage.getItem(guestPercent)) || 30)), answered:false};
  } catch { return {enabled:true, percent:30, answered:false}; }
}
let identity: {userId:string; token:string} | null = null;
let request = 0;
let state = {...guestPreferences(), account:false, ready:true, saving:false, error:false};
const listeners = new Set<() => void>();
function publish(patch: Partial<typeof state>) {
  state = {...state, ...patch};
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; }
export function useOverviewPreferences() { return useSyncExternalStore(subscribe, () => state); }

let stored: Preferences = guestPreferences();
let pending: Patch[] = [];
let writeTail: Promise<unknown> = Promise.resolve();
function accept(reply: Reply) {
  stored = {enabled:reply.enabled ?? true, percent:reply.percent, answered:reply.answered};
}
function display(error = false) {
  const next = {...stored};
  // Only acknowledge a one-time prompt after the server has recorded the choice.
  for (const patch of pending) if (!patch.answered) Object.assign(next,patch);
  publish({...next, saving:pending.length > 0, error});
}
export async function refreshOverview() {
  const owner = identity;
  if (!owner || session.token !== owner.token || pending.length) return false;
  const version = ++request;
  const current = () => owner === identity && session.token === owner.token && version === request;
  try {
    let reply = await api<Reply>("/settings/canvas-overview",{signal:AbortSignal.timeout(10000)});
    // Import the previous browser-wide opt-out once, without overwriting a
    // choice made on another device or assigning it to the next signed-in user.
    if (current() && reply.user_id === owner.userId && reply.enabled === null && !guestPreferences().enabled) {
      let imported = false;
      try { imported = !!localStorage.getItem("cg.canvas.overview-imported"); } catch { /* No legacy storage. */ }
      if (!imported) {
        reply = await api<Reply>("/settings/canvas-overview",{method:"PATCH",body:JSON.stringify({inherit_disabled:true}),signal:AbortSignal.timeout(10000)});
        if (current() && reply.user_id === owner.userId) {
          try { localStorage.setItem("cg.canvas.overview-imported","true"); } catch { /* Server preference takes precedence. */ }
        }
      }
    }
    if (!current() || reply.user_id !== owner.userId) return false;
    accept(reply); publish({...stored, ready:true, error:false});
    return true;
  } catch {
    if (current()) publish({error:true});
    return false;
  }
}
export function useOverviewAccount(userId?: string, token?: string) {
  useLayoutEffect(() => {
    identity = userId && token ? {userId, token} : null;
    ++request; pending = []; writeTail = Promise.resolve(); stored = guestPreferences();
    publish({...stored, account:!!identity, ready:!identity, saving:false, error:false});
    const refresh = () => { if (identity) void refreshOverview(); };
    refresh();
    const storage = (event: StorageEvent) => {
      if (identity && event.key === "cg.canvas.overview-sync:"+identity.userId) refresh();
      if (!identity && (event.key === null || event.key === legacyKey || event.key === guestPercent)) publish(guestPreferences());
    };
    window.addEventListener("storage",storage);
    window.addEventListener("focus",refresh);
    return () => {
      ++request; identity = null;
      window.removeEventListener("storage",storage);
      window.removeEventListener("focus",refresh);
    };
  },[userId,token]);
}

export function changeOverview(patch: Patch): Promise<boolean> {
  const owner = identity;
  if (owner) {
    const current = () => owner === identity && session.token === owner.token;
    if (!current() || !state.ready) return Promise.resolve(false);
    ++request; pending.push(patch); display();
    const send = async () => {
      if (!current()) return false;
      let ok = false;
      try {
        const reply = await api<Reply>("/settings/canvas-overview",{method:"PATCH",body:JSON.stringify(patch),signal:AbortSignal.timeout(10000)});
        if (current() && reply.user_id === owner.userId) {
          accept(reply); ok = true;
          try { localStorage.setItem("cg.canvas.overview-sync:"+owner.userId, crypto.randomUUID()); } catch { /* Account data is saved. */ }
        }
      } catch { /* Restore the last confirmed value and show the retry control. */ }
      if (current()) { pending = pending.filter(item => item !== patch); display(!ok); }
      return ok;
    };
    const result = writeTail.then(send);
    writeTail = result;
    return result;
  }
  if (patch.answered) return Promise.resolve(false);
  try {
    if (patch.enabled !== undefined) localStorage.setItem(legacyKey,String(patch.enabled));
    if (patch.percent !== undefined) localStorage.setItem(guestPercent,String(patch.percent));
  } catch { /* Keep the guest preference for this session. */ }
  publish(patch);
  return Promise.resolve(true);
}
