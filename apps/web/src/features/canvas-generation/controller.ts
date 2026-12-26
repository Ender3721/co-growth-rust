import { t } from "../../i18n";
import { canvasImageErrorMessage } from "../../canvasChatImages";
import { generationFailureText } from "../../generationErrors";
import { canvasGenerationPath } from "./snapshot";
import { explanationWithSources, partialStreamAnswer } from "./format";
import type { CanvasGeneration } from "./snapshot";
import type { GenerationController, GenerationOptions, GenerationStatus, TaskContext } from "./contracts";

type Task = { abort: AbortController; promise: Promise<unknown>; node: boolean; buffered: boolean };
/** One owner per canvas/session. Maps and abort controllers never escape this module. */
export function createCanvasGeneration(options: GenerationOptions): GenerationController {
  const jobs = new Map<string, Task>(), preparations = new Map<string, Task>(), listeners = new Set<() => void>();
  const owners = new Map<string, Task>();
  let active = false, epoch = 0, question: object | null = null;
  let status: GenerationStatus = { pendingIds: new Set(), busyNodeId: "", activeCount: 0 };
  const current = () => active && options.isCurrent();
  const allowed = () => current() && options.ports().canUseAi();
  const publish = (busyNodeId = status.busyNodeId) => {
    status = Object.freeze({ pendingIds: new Set([...jobs].filter(([, job]) => job.node).map(([key]) => key)), busyNodeId, activeCount: jobs.size + preparations.size });
    listeners.forEach(listener => listener());
  };
  function task<T>(map: Map<string, Task>, key: string, node: boolean, work: (context: TaskContext, task: Task) => Promise<T>): Promise<T | undefined> {
    if (!allowed() || map.has(key)) return Promise.resolve(undefined);
    const generation = epoch, abort = new AbortController();
    let resolve!: (value: T | undefined) => void;
    const promise = new Promise<T | undefined>(yes => resolve = yes);
    const item: Task = { abort, promise, node, buffered: false };
    const live = () => current() && generation === epoch;
    const valid = () => live() && !abort.signal.aborted && options.ports().canUseAi();
    // Reserve before subscribers/ports can reenter and before the first await.
    map.set(key, item); if (map === jobs) owners.set(key, item); publish();
    const context: TaskContext = { signal: abort.signal, current: valid };
    const cancelled = new Promise<undefined>(yes => abort.signal.addEventListener("abort", () => yes(undefined), { once: true }));
    void (async () => {
      try { return valid() ? await Promise.race([Promise.resolve().then(() => valid() ? work(context, item) : undefined), cancelled]) : undefined; }
      catch (error) { if (live()) options.ports().error(error instanceof Error ? error.message : t("生成失败")); return undefined; }
      finally {
        if (map.get(key) === item) { map.delete(key); if (live()) publish(); }
      }
    })().then(resolve);
    return promise;
  }
  const run = (nodeId: string, snapshot: CanvasGeneration): Promise<boolean> => {
    const mode = options.ports().fastMode?.() ?? { fast_mode: false };
    const generation: CanvasGeneration = { ...structuredClone(snapshot), status: "pending" };
    if (mode.fast_mode) generation.request = { ...generation.request, web_search_mode: "off", use_personal_context: false, html_embed_enabled: false };
    // Transport-only mode/session fields never contaminate the persisted retry schema.
    if (generation.kind === "standalone" || generation.kind === "conversation") delete generation.request.use_personal_context;
    return task(jobs, nodeId, true, async (context, job) => {
      const { signal } = context;
      const generationEpoch = epoch;
      const live = () => current() && epoch === generationEpoch && owners.get(nodeId) === job;
      let preview = "", timer: ReturnType<typeof setTimeout> | undefined, settled = false;
      const patch = (value: Partial<import("../../types").CanvasNode>, fastAnswer = false) => {
        if (!live()) return;
        options.ports().updateNodes(nodes => live() ? nodes.map(node => {
          if (node.id !== nodeId) return node;
          const next = { ...node, ...value };
          return fastAnswer ? options.ports().markFastAnswer?.(next) ?? next : next;
        }) : nodes);
      };
      const finishFailure = (error: unknown) => {
        if (settled) return;
        settled = true;
        if (!live()) return;
        const stopped = signal.aborted && signal.reason?.message === "generation_stopped";
        const message = stopped ? t("已停止") : generationFailureText(error);
        const partial = preview || generation.partial_answer || "";
        patch({ generation: { ...generation, status: stopped ? "stopped" : "failed", partial_answer: partial },
          subtitle: stopped ? t("已停止") : generation.kind === "explain" ? t("生成失败") : generation.kind === "standalone" ? t("独立问答 · 生成失败") : t("追问回答 · 生成失败"),
          content: partialStreamAnswer({ partialAnswer: partial }) + (stopped ? t("已停止，可修改问题后重新生成。") : t("生成失败：{0}", message)), updatedAt: new Date().toISOString() });
        if (!live()) return;
        options.ports().dirty();
        if (live()) (stopped ? options.ports().notice : options.ports().error)(message);
      };
      const onAbort = () => { if (timer !== undefined) clearTimeout(timer); finishFailure(signal.reason); };
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        patch({ generation, subtitle: generation.kind === "explain" ? t("正在生成详细解释") : generation.kind === "standalone" ? t("独立问答 · 正在生成") : t("追问回答 · 正在生成"), updatedAt: new Date().toISOString() });
        if (!context.current()) return false;
        options.ports().dirty();
        if (!context.current()) return false;
        const validate = options.ports().validateEdit;
        if (validate && !await validate()) throw new Error("无法确认画布编辑权限，请检查连接或重新打开画布。");
        if (!context.current()) return false;
        const result = await options.transport.stream(canvasGenerationPath(generation.kind), { ...generation.request, ...mode, memory_event_id: nodeId }, progress => {
          if (settled || !context.current()) return;
          preview = explanationWithSources(progress, generation.request.html_embed_enabled !== false);
          if (!job.buffered && timer === undefined) timer = setTimeout(() => {
            timer = undefined;
            if (!settled && context.current() && !job.buffered) patch({ content: preview });
          }, 40);
        }, signal);
        if (settled || !context.current()) return false;
        patch({ generation: null, subtitle: generation.kind === "explain" ? t("AI 解释") : generation.kind === "standalone" ? t("独立问答") : t("追问回答"), content: explanationWithSources(result, generation.request.html_embed_enabled !== false), updatedAt: new Date().toISOString() }, mode.fast_mode);
        settled = true;
        if (!live()) return false;
        options.ports().dirty();
        if (!live()) return false;
        options.ports().notice(t("回答已生成，记得保存画布")); return true;
      } catch (error) {
        finishFailure(new Error(canvasImageErrorMessage(error instanceof Error ? error.message : t("回答生成中断")))); return false;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      }
    }).then(Boolean);
  };
  return {
    available: allowed,
    getSnapshot: () => status,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; epoch++; },
    dispose() {
      active = false; epoch++; question = null;
      for (const item of [...jobs.values(), ...preparations.values()]) item.abort.abort();
      jobs.clear(); preparations.clear(); owners.clear(); publish("");
    },
    permissionsChanged() {
      if (allowed()) return;
      for (const item of [...jobs.values(), ...preparations.values()]) item.abort.abort(new Error("generation_stopped"));
      question = null; publish("");
    },
    pending: () => [...jobs.values(), ...preparations.values()].map(job => job.promise),
    running: key => jobs.has(key), preparing: key => preparations.has(key), run,
    stop(key) { if (current()) jobs.get(key)?.abort.abort(new Error("generation_stopped")); },
    buffer(nodeId) { if (current()) { const job = jobs.get(nodeId); if (job) job.buffered = true; } },
    prepare: (key, work) => task(preparations, key, false, work),
    auxiliary: (key, work) => task(jobs, key, false, work).then(Boolean),
    claimQuestion(nodeId) {
      if (!allowed() || question) return;
      const owner = {}; question = owner; publish(nodeId);
      return () => { if (question === owner) { question = null; if (current()) publish(""); } };
    }
  };
}
