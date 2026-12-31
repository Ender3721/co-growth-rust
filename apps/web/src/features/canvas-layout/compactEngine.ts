import type { CanvasNode, CanvasEdge } from "../../types";
import { t } from "../../i18n";
import type { CanvasLayoutPorts } from "./contracts";

export type CompactEngine = (nodes: CanvasNode[], edges: CanvasEdge[], measured?: ReturnType<CanvasLayoutPorts["measured"]>) => CanvasNode[];
const extent = (actual?: number, saved?: number) =>
  actual && actual > 0 && Number.isFinite(actual) ? Math.ceil(actual) : saved ?? 0;
interface LayoutExports {
  memory: WebAssembly.Memory;
  reserve(bytes: number, fields: number): number;
  fields(): number;
  layout(count: number): number;
}

async function instantiate(): Promise<CompactEngine> {
  // A versioned Vite chunk works with both the web server and Electron's local server.
  const { default: encoded } = await import("./compactBinary");
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(bytes, { clock: { mark() {} } });
  const wasm = instance.exports as unknown as LayoutExports;
  const encoder = new TextEncoder();

  return (nodes, edges, measured) => {
    if (!nodes.length) return nodes;
    // Mirror the R03 ABI. Only geometry, UTF-8 identifiers and relationships cross the boundary.
    let chars = 0;
    for (const n of nodes) chars += n.id.length + (n.parentNodeId?.length ?? 0);
    for (const e of edges) chars += e.source.length + e.target.length;
    const size = nodes.length * 9 + edges.length * 4;
    const address = wasm.reserve(chars * 3, size);
    const strings = new Uint8Array(wasm.memory.buffer, address, chars * 3);
    const fields = new Float64Array(wasm.memory.buffer, wasm.fields(), size);
    let index = 0, offset = 0;
    function put(value?: string | null) {
      fields[index++] = offset;
      if (value) offset += encoder.encodeInto(value, strings.subarray(offset)).written;
      fields[index++] = offset;
    }
    for (const n of nodes) {
      put(n.id); put(n.parentNodeId);
      fields[index++] = n.x; fields[index++] = n.y;
      // Flow measures the outer card in canvas units, including its controls.
      // The document keeps the user's optional dimensions on both toggles.
      const box = measured?.get(n.id);
      fields[index++] = extent(box?.width, n.width);
      fields[index++] = extent(box?.height, n.height);
      fields[index++] = (n.collapsed ? 4 : 0) |
        (n.type === "file" ? 1 : n.type === "folder" ? (n.directoryExpanded === false ? 3 : 2) : 0);
    }
    for (const e of edges) { put(e.source); put(e.target); }
    strings.fill(0, offset);
    const ptr = wasm.layout(nodes.length);
    if (!ptr) throw new Error(t("紧凑排列失败，请重试。"));
    // Rust may have grown memory during layout. Acquire a fresh view.
    const xy = new Float64Array(wasm.memory.buffer, ptr, nodes.length * 2);
    if (!xy.every(Number.isFinite)) throw new Error(t("紧凑排列失败，请重试。"));
    return nodes.map((node, i) => ({ ...node, x: xy[i * 2], y: xy[i * 2 + 1] }));
  };
}

let loading: Promise<CompactEngine> | undefined;
export function loadCompactEngine(): Promise<CompactEngine> {
  if (!loading) {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Compact engine timeout")), 5000);
    });
    loading = Promise.race([instantiate(), timeout])
      .finally(() => clearTimeout(timer))
      .catch(() => {
        loading = undefined;
        throw new Error(t("无法加载紧凑排列，请刷新后重试。"));
      });
  }
  return loading;
}
