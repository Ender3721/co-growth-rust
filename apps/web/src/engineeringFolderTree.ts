import { t, intlLocale } from "./i18n";
export type EngineeringTreeEntry = {
  id: string;
  name: string;
  path: string;
  kind: "folder" | "file";
  extension?: string;
  size?: number;
  file?: File;
  children: EngineeringTreeEntry[];
  /** Reads only the requested additional levels; never persisted with canvas data. */
  readChildren?: (depth: number) => Promise<EngineeringTreeEntry[]>;
  readFile?: () => Promise<File>;
  /** Browser-only directory capability; never included in canvas payloads. */
  directoryHandle?: DirectoryHandle;
};

type FileSystemEntryLike = {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
};

type FileSystemFileEntryLike = FileSystemEntryLike & {
  file: (success: (file: File) => void, failure?: (error: DOMException) => void) => void;
};

type FileSystemDirectoryReaderLike = {
  readEntries: (success: (entries: FileSystemEntryLike[]) => void, failure?: (error: DOMException) => void) => void;
};

type FileSystemDirectoryEntryLike = FileSystemEntryLike & {
  createReader: () => FileSystemDirectoryReaderLike;
};

export type DirectoryHandle = {
  kind: "directory"; name: string; values: () => AsyncIterable<DirectoryHandle | FileHandle>;
  getDirectoryHandle?: (name: string) => Promise<DirectoryHandle>;
  getFileHandle?: (name: string) => Promise<FileHandle>;
  queryPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
};
type FileHandle = { kind: "file"; name: string; getFile: () => Promise<File> };
type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options: { id: string; mode: "read" }) => Promise<DirectoryHandle>;
};

export async function handleToTree(handle: DirectoryHandle | FileHandle, parentPath: string, depth: number): Promise<EngineeringTreeEntry> {
  const path = parentPath ? `${parentPath}/${handle.name}` : handle.name;
  if (handle.kind === "file") {
    const file = await handle.getFile();
    return { id: stableId(path), name: handle.name, path, kind: "file", extension: extensionOf(handle.name), size: file.size, file, readFile: () => handle.getFile(), children: [] };
  }
  const readChildren = async (levels: number) => {
    if (levels < 1) return [];
    const trees: EngineeringTreeEntry[] = [];
    let batch: Array<DirectoryHandle | FileHandle> = [];
    for await (const child of handle.values()) {
      batch.push(child);
      if (batch.length === 32) {
        trees.push(...await Promise.all(batch.map(entry => handleToTree(entry, path, levels))));
        batch = [];
      }
    }
    trees.push(...await Promise.all(batch.map(entry => handleToTree(entry, path, levels))));
    return trees.sort(compareEntries);
  };
  return { id: stableId(path), name: handle.name, path, kind: "folder", children: depth > 1 ? await readChildren(depth - 1) : [], readChildren, directoryHandle: handle };
}

/** Call directly from a user gesture. Never fall back to a recursive file input. */
export async function pickEngineeringDirectory(depth = 2): Promise<EngineeringTreeEntry | undefined> {
  const pickerWindow = window as DirectoryPickerWindow;
  if (!pickerWindow.showDirectoryPicker) throw new Error(t("当前浏览器不支持按层选择目录，请使用 Chrome 或 Edge，或将文件夹拖入画布。"));
  let handle: DirectoryHandle;
  try {
    handle = await pickerWindow.showDirectoryPicker({ id: "co-growth-engineering", mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return undefined;
    throw error;
  }
  return handleToTree(handle, "", depth);
}

function stableId(path: string) {
  let hash = 2166136261;
  for (const character of path) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `local-${(hash >>> 0).toString(36)}`;
}

function extensionOf(name: string) {
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index + 1).toLocaleLowerCase() : undefined;
}

function readFileMetadata(entry: FileSystemFileEntryLike) {
  return new Promise<File | undefined>((resolve) => entry.file(resolve, () => resolve(undefined)));
}

async function readDirectoryEntries(entry: FileSystemDirectoryEntryLike) {
  const reader = entry.createReader();
  const entries: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    entries.push(...batch);
  }
  return entries;
}

async function entryToTree(entry: FileSystemEntryLike, parentPath: string, depth: number): Promise<EngineeringTreeEntry> {
  const path = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await readFileMetadata(entry as FileSystemFileEntryLike);
    return { id: stableId(path), name: entry.name, path, kind: "file", extension: extensionOf(entry.name), size: file?.size, file,
      readFile: () => new Promise<File>((resolve, reject) => (entry as FileSystemFileEntryLike).file(resolve, reject)), children: [] };
  }
  const readChildren = async (levels: number) => {
    const children = await readDirectoryEntries(entry as FileSystemDirectoryEntryLike);
    const trees: EngineeringTreeEntry[] = [];
    // Bound concurrent file reads for wide directories.
    for (let index = 0; index < children.length; index += 32) {
      trees.push(...await Promise.all(children.slice(index, index + 32).map(child => entryToTree(child, path, levels))));
    }
    return trees.sort(compareEntries);
  };
  return { id: stableId(path), name: entry.name, path, kind: "folder", children: depth > 1 ? await readChildren(depth - 1) : [], readChildren };
}

export async function engineeringTreeFromDrop(items: DataTransferItemList, depth = 2) {
  const roots: EngineeringTreeEntry[] = [];
  for (const item of Array.from(items)) {
    if (item.kind !== "file") continue;
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry?.();
    if (entry) roots.push(await entryToTree(entry, "", depth));
  }
  roots.sort(compareEntries);
  return roots;
}

export function engineeringTreeFromFileList(files: FileList | readonly File[], depth = 2, prefix = "") {
  const virtualRoot: EngineeringTreeEntry = {
    id: "local-virtual-root",
    name: t("所选文件夹"),
    path: t("所选文件夹"),
    kind: "folder",
    children: []
  };

  const byPath = new Map<string, EngineeringTreeEntry>();
  const retainedFiles = Array.from(files);
  for (const file of retainedFiles) {
    const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (prefix && !relativePath.startsWith(prefix + "/")) continue;
    const segments = (prefix ? relativePath.slice(prefix.length + 1) : relativePath).split("/").filter(Boolean);
    let parent = virtualRoot;
    let currentPath = prefix;
    segments.slice(0, depth).forEach((segment, index) => {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const isFile = index === segments.length - 1;
      let child = byPath.get(currentPath);
      if (!child) {
        const childPath = currentPath;
        child = {
          id: stableId(currentPath),
          name: segment,
          path: currentPath,
          kind: isFile ? "file" : "folder",
          extension: isFile ? extensionOf(segment) : undefined,
          size: isFile ? file.size : undefined,
          file: isFile ? file : undefined,
          children: [],
          readChildren: isFile ? undefined : async levels => engineeringTreeFromFileList(retainedFiles, levels, childPath)
        };
        parent.children.push(child);
        byPath.set(currentPath, child);
      }
      parent = child;
    });
  }

  sortTree(virtualRoot);
  return virtualRoot.children;
}

export function engineeringTreeFiles(roots: EngineeringTreeEntry[], nodeLimit = Number.POSITIVE_INFINITY, depth = Number.POSITIVE_INFINITY) {
  const files: Array<{ path: string; file: File }> = [];
  let visited = 0;
  const visit = (entry: EngineeringTreeEntry, level: number) => {
    if (level > depth) return;
    if (visited >= nodeLimit) return;
    visited += 1;
    if (entry.kind === "file" && entry.file) files.push({ path: entry.path, file: entry.file });
    entry.children.forEach(child => visit(child, level + 1));
  };
  roots.forEach(root => visit(root, 1));
  return files;
}

export function engineeringTreeCount(roots: EngineeringTreeEntry[], depth: number): number {
  return depth < 1 ? 0 : roots.reduce((count, entry) => count + 1 + engineeringTreeCount(entry.children, depth - 1), 0);
}

export function confirmEngineeringImport(existing: number, requested: number, capacity: number) {
  const added = Math.min(requested, capacity);
  if (existing + added <= 1000 && requested <= capacity) return true;
  const limit = requested > capacity ? t("受画布上限限制，本次只导入前 {0} 个节点，其余不会加入。\n", added) : "";
  return window.confirm(limit + t("本次将导入 {0} 个节点，画布合计 {1} 个。超过 1000 个节点可能会卡顿，确认导入？", added, existing + added));
}

export function rebaseEngineeringTree(roots: EngineeringTreeEntry[], from: string, to: string): EngineeringTreeEntry[] {
  return roots.map(entry => ({ ...entry, path: to + entry.path.slice(from.length),
    children: rebaseEngineeringTree(entry.children, from, to),
    readChildren: entry.readChildren ? async depth => rebaseEngineeringTree(await entry.readChildren!(depth), from, to) : undefined }));
}

// Keep recent canvases in this login session. Native directory handles are also
// remembered locally by engineeringLocalSources; canvas payloads stay unchanged.
let directorySession = "";
const directoryCanvases = new Map<string, Map<string, EngineeringTreeEntry>>();
export function engineeringNodeSources(canvasId: string, token: string) {
  if (token !== directorySession) { directoryCanvases.clear(); directorySession = token; }
  const sources = directoryCanvases.get(canvasId) || new Map<string, EngineeringTreeEntry>();
  directoryCanvases.delete(canvasId); directoryCanvases.set(canvasId, sources);
  if (directoryCanvases.size > 10) directoryCanvases.delete(directoryCanvases.keys().next().value!);
  return sources;
}

function compareEntries(left: EngineeringTreeEntry, right: EngineeringTreeEntry) {
  if (left.kind !== right.kind) return left.kind === "folder" ? -1 : 1;
  return left.name.localeCompare(right.name, intlLocale());
}

function sortTree(entry: EngineeringTreeEntry) {
  entry.children.sort(compareEntries);
  entry.children.forEach(sortTree);
}
