import { engineeringNodeSources, handleToTree, pickEngineeringDirectory, rebaseEngineeringTree, type DirectoryHandle, type EngineeringTreeEntry } from "./engineeringFolderTree";
import type { CanvasNode } from "./types";
import { t } from "./i18n";

const databaseName = "cg.engineering-directories.v1";
type SavedDirectory = { path: string; handle: DirectoryHandle };
type LocalScope = { canvasId: string; token: string; current: () => boolean };

async function directoryDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("directories");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function scopeKey(canvasId: string, token: string) {
  // Store no login credential, file body or machine path in the directory index.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("") + ":" + canvasId;
}

export async function rememberEngineeringSources(canvasId: string, token: string, entries: ReadonlyMap<string, EngineeringTreeEntry>) {
  const sources = engineeringNodeSources(canvasId, token);
  for (const [id, entry] of entries) sources.set(id, entry);
  const directories = [...entries].filter(([, entry]) => entry.directoryHandle);
  if (!directories.length || !token) return;
  let database: IDBDatabase | undefined;
  try {
    const key = await scopeKey(canvasId, token);
    database = await directoryDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database!.transaction("directories", "readwrite");
      transaction.oncomplete = () => resolve(); transaction.onerror = transaction.onabort = () => reject(transaction.error);
      for (const [id, entry] of directories) transaction.objectStore("directories").put({ path: entry.path, handle: entry.directoryHandle }, key + ":" + id);
    });
  } catch { /* Private mode/storage limits can still use the current session's handles. */ }
  finally { database?.close(); }
}

async function savedDirectory(node: CanvasNode, scope: LocalScope) {
  const path = node.sourceTerm || node.title;
  const cached = engineeringNodeSources(scope.canvasId, scope.token).get(node.id);
  if (cached?.path === path && cached.directoryHandle) return cached.directoryHandle;
  if (!scope.token) return;
  let database: IDBDatabase | undefined;
  try {
    const key = await scopeKey(scope.canvasId, scope.token);
    database = await directoryDatabase();
    const saved = await new Promise<SavedDirectory | undefined>((resolve, reject) => {
      const request = database!.transaction("directories").objectStore("directories").get(key + ":" + node.id);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    if (saved?.path === path && saved.handle.kind === "directory") return saved.handle;
  } catch { /* Fall back to an explicit directory selection when local storage is unavailable. */ }
  finally { database?.close(); }
}

function foldersFor(node: CanvasNode, nodes: CanvasNode[]) {
  const byId = new Map(nodes.map(item => [item.id, item])), seen = new Set<string>(), folders: CanvasNode[] = [];
  let item: CanvasNode | undefined = node.type === "folder" ? node : byId.get(node.parentNodeId || "");
  while (item && !seen.has(item.id)) {
    seen.add(item.id);
    if (item.type !== "folder") break;
    folders.push(item); item = byId.get(item.parentNodeId || "");
  }
  return folders;
}

function relativeParts(path: string, root: string) {
  if (path === root) return [];
  if (!path.startsWith(root + "/")) throw new Error(t("文件路径与工程目录不匹配。"));
  const parts = path.slice(root.length + 1).split("/");
  if (parts.some(part => !part || part === "." || part === ".." || /[\\\0]/.test(part))) throw new Error(t("文件路径无效。"));
  return parts;
}

async function readable(handle: DirectoryHandle, scope: LocalScope, allowPrompt = true) {
  if (!scope.current()) return false;
  if (handle.queryPermission && await handle.queryPermission({ mode: "read" }) !== "granted") {
    if (!allowPrompt || !scope.current()) return false;
    if (!handle.requestPermission || await handle.requestPermission({ mode: "read" }) !== "granted") throw new Error(t("尚未获得目录读取权限，请允许读取后重试。"));
  }
  return scope.current();
}

async function descend(handle: DirectoryHandle, parts: string[], scope: LocalScope) {
  for (const name of parts) {
    if (!scope.current()) return;
    if (!handle.getDirectoryHandle) return;
    handle = await handle.getDirectoryHandle(name);
  }
  return scope.current() ? handle : undefined;
}

export async function restoreEngineeringDirectory(node: CanvasNode, nodes: CanvasNode[], scope: LocalScope) {
  for (const folder of foldersFor(node, nodes)) {
    const handle = await savedDirectory(folder, scope);
    if (!scope.current()) return;
    if (!handle || !await readable(handle, scope)) continue;
    const found = await descend(handle, relativeParts(node.sourceTerm || node.title, folder.sourceTerm || folder.title), scope);
    if (!found) continue;
    const entry = await handleToTree(found, "", 1);
    const source = rebaseEngineeringTree([entry], entry.path, node.sourceTerm || node.title)[0];
    if (scope.current()) engineeringNodeSources(scope.canvasId, scope.token).set(node.id, source);
    return source;
  }
}

export async function readEngineeringLocalFile(node: CanvasNode, nodes: CanvasNode[], scope: LocalScope,
  options: { chooseRoot: boolean; allowPrompt?: boolean; onChooseRoot: (name: string) => void }) {
  const folders = foldersFor(node, nodes), path = node.sourceTerm || node.title;
  const read = async (handle: DirectoryHandle, root: CanvasNode) => {
    const parts = relativeParts(path, root.sourceTerm || root.title), name = parts.pop();
    if (!name || !await readable(handle, scope, options.allowPrompt)) return;
    const parent = await descend(handle, parts, scope);
    if (!parent?.getFileHandle || !scope.current()) return;
    return (await parent.getFileHandle(name)).getFile();
  };
  try {
    for (const folder of folders) {
      const handle = await savedDirectory(folder, scope);
      if (!scope.current()) return null;
      if (handle) {
        const file = await read(handle, folder);
        if (file) return scope.current() ? file : null;
      }
    }
    const root = folders[folders.length - 1];
    if (!root || !options.chooseRoot || !("showDirectoryPicker" in window) || typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker !== "function") return;
    if (!scope.current()) return null;
    const rootPath = root.sourceTerm || root.title, name = rootPath.split("/").pop()!;
    relativeParts(path, rootPath);
    options.onChooseRoot(name);
    const chosen = await pickEngineeringDirectory(1);
    if (!scope.current() || !chosen) return null;
    if (chosen.name !== name) throw new Error(t("所选工程目录不匹配，请选择“{0}”。", name));
    const file = chosen.directoryHandle && await read(chosen.directoryHandle, root);
    if (!file || !scope.current()) return null;
    await rememberEngineeringSources(scope.canvasId, scope.token, new Map([[root.id, rebaseEngineeringTree([chosen], chosen.path, rootPath)[0]]]));
    return scope.current() ? file : null;
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") throw new Error(t("工程目录中找不到“{0}”，文件可能已移动或删除。", path));
    throw error;
  }
}
