import { useState } from "react";
import type { Runtime } from "./runtime";
import { segment } from "./segment";
import { turns } from "./turns";
import { star } from "./star";
import { chain } from "./chain";
import { generationPlan, type GeneratorMethods } from "./generation";
import type { Commit, Proposal } from "./draft";
import { Source } from "./Source";

const methods: GeneratorMethods = {
  split: new Map([
    ["text.paragraph", { hint: "每两个段落之间留一行空白。", run: segment }],
    ["text.turn", { hint: "每轮以「说话人：内容」开头。", run: turns }]
  ]),
  organize: new Map([["graph.chain", chain], ["graph.star", star]])
};

export function Generate({ runtime, busy, commit, configure }: {
  runtime: Runtime; busy: boolean; commit: Commit; configure: () => void
}) {
  const [text, edit] = useState("");
  const [reading, setReading] = useState(false);
  const [preview, show] = useState<{ key: string; result: Proposal }>();
  const [error, say] = useState("");
  const plan = generationPlan(runtime, methods);
  if (!plan) return <>
    <p role="alert">当前生成方式不可用。请检查材料、分切和连线设置。</p>
    <button onClick={configure}>更换方式</button>
  </>;
  // The builder can be opened above this dialog. Keep the source text, but
  // never present an earlier provider's output as the newly selected method.
  const draft = preview?.key === plan.key ? preview.result : undefined;
  const incoming = draft?.items.map((): number[] => []) ?? [];
  if (draft) for (const {from, to} of draft.links) incoming[to].push(from + 1);
  function update(value: string) { edit(value); show(undefined); say(""); }
  return <>
    <div className="lc-row"><span>{plan.title}</span><button disabled={reading} onClick={configure}>更换方式</button></div>
    {draft ? <>
      <p>将加入 {draft.items.length} 张卡片和 {draft.links.length} 条结构线。</p>
      <div className="lc-buttons">
        <button className="lc-primary" disabled={busy} onClick={() => commit(draft)}>确认放入画布</button>
        <button disabled={busy} onClick={() => show(undefined)}>修改材料</button>
      </div>
      {draft.items.map((m, i) => <article className="lc-fragment" key={i}><h4>{i+1} · {m.title}</h4>
          <p className="lc-copy">{m.content}</p>
          {!!incoming[i].length && <small>连接自第 {incoming[i].join("、")} 张</small>}
        </article>)}
    </> : <>
      {preview && <p role="status">生成方式已更换，原材料已保留。请重新预览。</p>}
      <p>{plan.hint}</p>
      <Source file={plan.file} value={text} update={update} reading={reading} onReading={setReading}/>
      {error && <p role="alert">{error}</p>}
      <button className="lc-primary" disabled={reading || !text.trim()} onClick={() => {
        try { show({ key: plan.key, result: plan.preview(text) }); say(""); }
        catch (problem) { say(problem instanceof Error ? problem.message : "生成失败，请检查材料。"); }
      }}>预览结果</button>
    </>}
  </>;
}
