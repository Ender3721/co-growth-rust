import encoded from "./binary.js";

type Engine = {
  memory: WebAssembly.Memory;
  abi(): number;
  card_binding(source: number, collection: number, personal: number, exporting: number): number;
  reserve(length: number): number;
  invoke(): number;
  result(): number;
};

let instance: Engine | undefined;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

// Instantiate lazily. No remote load, worker or Node-specific API. WASM has no
// imports, cannot call back into JS, and never retains a domain session.
function engine(): Engine {
  if (instance) return instance;
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Engine;
  if (wasm.abi() !== 1) throw new Error("information_core_version");
  return instance = wasm;
}

export function invoke<T>(request: object): T {
  const input = encoder.encode(JSON.stringify(request));
  const wasm = engine();
  const start = wasm.reserve(input.byteLength);
  if (!start) throw new RangeError("information_core_input_limit");
  new Uint8Array(wasm.memory.buffer, start, input.byteLength).set(input);
  const size = wasm.invoke();
  if (!size) throw new Error("information_core_invalid_request");
  // A call may grow memory. Never hold typed-array views across calls.
  const view = new Uint8Array(wasm.memory.buffer, wasm.result(), size);
  try { return JSON.parse(decoder.decode(view)) as T; }
  finally { view.fill(0); }
}

export function cardBinding(source?: string, collection?: string, personal?: string, exporting = false) {
  const slot = engine().card_binding(+!!source, +!!collection, +!!personal, +exporting);
  return [undefined, source, collection, personal][slot];
}
