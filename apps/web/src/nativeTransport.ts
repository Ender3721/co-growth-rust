type NativeBridge = { getServerUrl(): string; getAppVersion?(): string; request(id: string, payload: string): void; cancel(id: string): void; openServerSettings?(): void; openGraphFile?(): void; setGraphFullscreen?(enabled: boolean): void };
declare global { interface Window { CoGrowthNative?: NativeBridge } }
const bridge = typeof window === "undefined" ? undefined : window.CoGrowthNative;
export const serverIdentity = (bridge?.getServerUrl() || (typeof location === "undefined" ? "" : location.origin)).replace(/\/$/, "");
export const sessionKey = bridge ? `cg.session:${serverIdentity}` : "cg.session";
export const canConfigureServer = Boolean(bridge?.openServerSettings);
export function openServerSettings() { bridge?.openServerSettings?.(); }
export const canImportNativeGraph = Boolean(bridge?.openGraphFile);
export function openNativeGraphFile() { bridge?.openGraphFile?.(); }
export function setNativeGraphFullscreen(enabled: boolean) { bridge?.setGraphFullscreen?.(enabled); }
let readOnly = false;
export function setMobileReadOnly(value: boolean) { readOnly = value; }

type Reply = { id: string; status?: number; body?: string; contentType?: string; error?: string };
const pending = new Map<string, (reply: Reply) => void>();
let serial = 0;
if (bridge) window.addEventListener("cg-native-response", ((event: CustomEvent<Reply>) => pending.get(event.detail.id)?.(event.detail)) as EventListener);

// Only API requests cross the bridge. UI code and lazy chunks always stay in the APK.
export async function appFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const method = (options.method || "GET").toUpperCase();
  if (readOnly && !["GET", "HEAD"].includes(method) && !(method === "POST" && /^\/api\/auth\/(?:login|register|(?:email-verification|password-reset)\/(?:request|confirm))$/.test(new URL(url, location.origin).pathname))) throw new Error("offline_read_only");
  if (!bridge) return fetch(url, options);
  const path = new URL(url, location.origin).pathname + new URL(url, location.origin).search;
  if (!path.startsWith("/api/")) throw new Error("invalid_api_path");
  const headers = Object.fromEntries(new Headers(options.headers).entries());
  let body = "";
  if (options.body != null) {
    const bytes = new Uint8Array(await new Response(options.body).arrayBuffer());
    for (let offset = 0; offset < bytes.length; offset += 8192) body += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    body = btoa(body);
  }
  return new Promise((resolve, reject) => {
    const id = `${Date.now()}-${++serial}`;
    const cleanup = () => { clearTimeout(timer); pending.delete(id); options.signal?.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); bridge.cancel(id); reject(new DOMException("Aborted", "AbortError")); };
    const generation = method === "POST" && /^\/api\/(?:canvas-standalone-question|canvas-conversation-question|canvas-html|explain|follow-up)$/.test(new URL(url, location.origin).pathname);
    const timer = setTimeout(abort, generation ? 305000 : 95000);
    pending.set(id, reply => {
      cleanup();
      if (reply.error) { reject(new Error(reply.error)); return; }
      try {
        const bytes = Uint8Array.from(atob(reply.body || ""), char => char.charCodeAt(0));
        resolve(new Response(reply.status === 204 ? null : bytes, { status: reply.status, headers: { "content-type": reply.contentType || "application/json" } }));
      } catch (error) { reject(error); }
    });
    if (options.signal?.aborted) { abort(); return; }
    options.signal?.addEventListener("abort", abort, { once: true });
    try { bridge.request(id, JSON.stringify({ path, method, headers, body })); }
    catch (error) { cleanup(); reject(error); }
  });
}
