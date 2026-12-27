import { useState } from "react";
import type { Runtime } from "./runtime";
import { segment } from "./segment";
import { turns } from "./turns";
import { star } from "./star";
import { chain } from "./chain";
import { generationPlan, type GeneratorMethods } from "./generation";
import type { Proposal } from "./draft";
import {BatchControls,batchAt,bounds,limit} from "./batches";
import {DraftStatus,useKeepDraft,type DraftSlot,type Material} from "./panelDrafts";
import { Fragments } from "./Fragments";
import { t } from "../i18n";
import { Source } from "./Source";

const methods: GeneratorMethods = {
  split: new Map([
    ["text.paragraph", { hint: "每两个段落之间留一行空白。", run: segment }],
    ["text.turn", { hint: "每轮以「说话人：内容」开头。", run: turns }]
  ]),
  organize: new Map([["graph.chain", chain], ["graph.star", star]])
};

export function Generate({ runtime, busy, commit, configure, slot, reset }: {
  slot: DraftSlot<Material>; reset: () => void; runtime: Runtime; busy: boolean; commit: (proposal:Proposal,next?:Material)=>void; configure: () => void
}) {
  const [saved] = useState(slot.read);
  const [text, edit] = useState(saved?.text ?? "");
  const [reading, setReading] = useState(false);
  const [preview, show] = useState<Material["preview"]>(saved?.preview);
  const [material, returnToSource] = useState(saved?.material ?? false);
  const [batch, choose] = useState(saved?.batch);
  const [error, say] = useState("");
  const keep = !!text.trim() || !!preview;
  useKeepDraft(slot, keep ? {text, preview, material, batch} : undefined);
  const status = keep && <DraftStatus restored={!!saved} disabled={reading || busy} clear={reset}/>;
  const plan = generationPlan(runtime, methods);
  if (!plan) return <>
    {status}
    <p role="alert">{t("当前生成方式不可用。请检查材料、分切和连线设置。")}</p>
    <button onClick={configure}>{t("更换方式")}</button>
  </>;
  // The builder can be opened above this dialog. Keep the source text, but
  // never present an earlier provider's output as the newly selected method.
  const active = preview?.key === plan.key ? preview : undefined;
  const group=batch?.key===plan.key ? batch : undefined;
  const range=group&&bounds(group);
  const reuse=active && (!group || (range && active.first===range.first && active.rows.length===range.last-range.first+1));
  function update(value: string) { edit(value); show(undefined); choose(undefined); say(""); }
  const selected=plan;
  function reviewMaterial(){
    try {
      if(!reuse){
        const all=selected.split(text);
        if(!group&&(all.length>limit || (all.length>1&&all.some(p=>p.content.length>20000)))){
          // A range only applies to the parser that numbered these sections.
          show(undefined);choose(batchAt(selected.key,all.length));say("");return;
        }
        if(group&&!range)return;
        const first=range?.first??1;
        const items=all.slice(first-1,range?.last);
        const long=items.findIndex(row=>row.content.length>20000);
        if(long>=0){say(t("第 {0} 段超过 2 万字，请缩短该段或改选其他范围。",first+long));return;}
        const proposal=selected.preview(items);
        if(active&&!window.confirm(t("更换范围会重置本批预览中的修改，继续吗？")))return;
        show({key:selected.key,first,rows:proposal.items.map(item=>({...item,included:true}))});
      }
      returnToSource(false);say("");
    } catch (problem) { say(t(problem instanceof Error?problem.message:"生成失败，请检查材料。")); }
  }
  const next=group?.keep&&range&&range.last<group.count
    ? {text,batch:batchAt(group.key,group.count,range.last+1),material:true} : undefined;
  const controls=group&&<BatchControls text={text} split={plan.split} value={group} disabled={reading||busy} preview={!!active&&!material}
    update={value=>{choose(value);say("");}}/>;
  return <>
    <div className="lc-row"><span>{t(plan.parser)} · {t(plan.organizer)}</span><button disabled={reading||busy} onClick={configure}>{t("更换方式")}</button></div>
    {status}
    {active&&!material?<>{controls}<Fragments rows={active.rows} update={rows=>show({...active,rows})}
      back={()=>returnToSource(true)} organize={plan.organize} busy={busy} commit={proposal=>commit(proposal,next)}/></>:<>
      {preview&&!active&&<p role="status">{t("生成方式已更换，原材料已保留。请重新预览。")}</p>}
      {active&&<p role="status">{t("重新编辑材料会重置预览中的卡片和连线。")}</p>}
      <p>{t(plan.hint)}</p>
      <Source file={plan.file} value={text} update={update} reading={reading} onReading={setReading}/>
      {controls}
      {error && <p role="alert">{error}</p>}
      <div className="lc-buttons">
        <button className="lc-primary" disabled={reading||busy||!text.trim()||!!group&&!range} onClick={reviewMaterial}>
          {reuse?t("返回预览"):group?t("预览所选范围"):t("预览结果")}
        </button>
      </div>
    </>}
  </>;
}
