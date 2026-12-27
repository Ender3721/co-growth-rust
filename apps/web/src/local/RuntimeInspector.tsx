import {t} from "../i18n";
import {ArrowLeftRight,Check,ChevronRight,Plus,Power,RotateCcw,Trash2,Unplug} from "lucide-react";
import {layers,phase,phaseNames,runtimeRepo,type Apply,type Change,type Impact,type Runtime} from "./runtime";
import {failure} from "./repository";
import {useEffect,useRef,useState} from "react";

// Settings and the construction space use the same revisioned preview and
// confirmation, including consent for reactivating a hosted model.
export function useModuleChanges(data:Runtime,apply:(next:Runtime)=>void){
  const [pending,prompt]=useState<{change:Change;plan:Impact;revision:number}>();
  const [busy,wait]=useState(false),[error,report]=useState("");
  const lock=useRef(false);
  async function run(fn:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;wait(true);report("");
    try{await fn();}catch(e){report(failure(e));}
    finally{lock.current=false;wait(false);}
  }
  function edit(change:Change){
    if(pending)return;
    void run(async()=>{
      const plan=await runtimeRepo().preview(data.revision,change);
      prompt({change,plan,revision:data.revision});
    });
  }
  function confirm(stop:boolean,outbound:boolean){
    if(!pending)return;
    void run(async()=>{
      try{apply(await runtimeRepo().apply(pending.revision,pending.change,pending.plan.token,stop,outbound));}
      finally{prompt(undefined);}
    });
  }
  const retry=()=>void run(async()=>apply(await runtimeRepo().read()));
  const review=pending&&<Review data={data} operation={pending.change} preview={pending.plan}
    busy={busy} confirm={confirm} back={()=>prompt(undefined)}/>;
  return {busy,edit,error,retry,review};
}

type Props={data:Runtime;focus:string;choose:(id:string)=>void;edit:Apply;open:(id:string)=>void};
export function Inspector({data:r,focus:id,choose,edit,open}:Props){
  const {modules,slots}=r.catalog;
  const mod=modules[id];
  const on=r.device.installed[id];
  const inputs=r.diagram.ports.filter(p=>p.consumer===id);
  const outputs=Object.values(slots).filter(s=>r.device.links[s.id]?.includes(id));
  const candidates=r.diagram.ports.filter(p=>p.connectable.includes(id)).map(p=>slots[p.id]);
  if(!mod)return null;
  return <section className="run-info">
    <div className="run-kicker">{mod.scope} · {layers[mod.layer]} · {mod.location==="external"?t("外部服务"):mod.location==="cloud"?"云端":"本机"}</div>
    <h2>{mod.name}</h2><p>{mod.task}</p>
    <small>{phase(r,id)} · {mod.id}</small>
    {r.phases[id]==="standby"&&<p>已保留本机设置。接入正在使用的功能后即可生效。</p>}
    {mod.layer!=="core"&&<div className="run-actions">
      {on===undefined?<button onClick={()=>edit({op:"install",id})}><Plus/>加入本机</button>:<>
        <button onClick={()=>edit({op:on?"disable":"enable",id})}><Power/>{on?"关闭":"启用"}本机实现</button>
        <button onClick={()=>edit({op:"uninstall",id})}><Trash2/>卸载</button>
      </>}
    </div>}
    <h3>提供能力</h3>
    {mod.offers.map(p=><p key={p.capability}>{p.capability} v{p.version}<br/><code>{p.input} → {p.output}</code></p>)}
    {inputs.length>0&&<h3>所需能力</h3>}
    {inputs.map(port=>{
      const s=slots[port.id],choices=port.providers.map(provider=>modules[provider]);
      const gap=r.report.gaps.find(g=>g.slot===s.id);
      return <div className="run-port" key={s.id}>
        <strong>{s.name}</strong><small>{s.min?"必需":"可选"} · 最多 {s.max} 个</small>
        {gap&&<p>{s.min?"缺少能力，暂停此功能":"增强入口未启用"}</p>}
        {choices.map(m=>{
          const connected=r.device.links[s.id]?.includes(m.id);
          return <div key={m.id} className="run-row">
            <button onClick={()=>choose(m.id)}>{m.name}{connected&&!r.report.bound[s.id]?.includes(m.id)?" · 暂停":""}<ChevronRight/></button>
            <button onClick={()=>edit({op:connected?"disconnect":"connect",slot:s.id,id:m.id})} disabled={!connected&&!port.connectable.includes(m.id)}>
              {connected?<Unplug/>:<ArrowLeftRight/>}{connected?"断开":s.max===1&&port.connected.length?"换用":"接入"}</button>
          </div>;
        })}
      </div>;
    })}
    {outputs.length>0&&<><h3>直接使用方</h3>{outputs.map(s=><button key={s.id} onClick={()=>choose(s.consumer)}>
      {modules[s.consumer].name} · {s.min?"必需":"可选"}<ChevronRight/></button>)}</>}
    {candidates.length>0&&on&&<><h3>可以接入</h3>{candidates.map(s=><div key={s.id} className="run-row">
      <button onClick={()=>choose(s.consumer)}>{modules[s.consumer].name} · {s.protocol.capability}<ChevronRight/></button>
      <button onClick={()=>edit({op:"connect",slot:s.id,id})}>{s.max===1&&r.device.links[s.id]?.length?"换用":"接入"}</button>
    </div>)}</>}
    <h3>状态归属</h3><p>{mod.owns}</p><p>{mod.fallback}</p>
    {mod.outbound.length>0&&<p>仅发送 {mod.outbound.join("、")}</p>}
    <h3>源码与验收</h3><code>{mod.entry}</code><code>{mod.verify}</code>
    <div className="run-actions"><button onClick={()=>open(id)}><RotateCcw/>回到对应功能</button></div>
  </section>;
}

export function Review({data,preview,operation,back,confirm,busy}:{data:Runtime;preview:Impact;operation:Change;
 back:()=>void;confirm:(stop:boolean,consent:boolean)=>void;busy:boolean}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
  const [stop,halt]=useState(false),[consent,allow]=useState(false);
  const names=(ids:string[])=>ids.map(id=>data.catalog.modules[id]?.name||id).join("、");
  const p=preview.impact;
  const mode="op" in operation?({enable:"启用",disable:"关闭",uninstall:"卸载",install:"加入",connect:"接入",disconnect:"断开",defaults:"恢复默认"})[operation.op]:"恢复上次配置";
  return <dialog ref={dialog} className="run-review" onCancel={e=>{e.preventDefault();if(!busy)back();}} role="alertdialog" aria-label="确认影响范围">
    <h2>{mode}{"id" in operation&&" · "+names([operation.id])}</h2>
    <p>本机所有空间共用这套功能。已有对象、进度和历史记录会保留。</p>
    <article>
      <strong>影响范围</strong>
      {p.transitions.map(t=><p className="run-transition" key={t.id} data-phase={t.to}>
        <b>{names([t.id])}</b><span>{phaseNames[t.from]} → {phaseNames[t.to]}</span>
      </p>)}
      {!p.transitions.length&&<p>现有功能可以继续使用。</p>}
      {p.gaps.map(g=><p key={g.slot}>{names([g.consumer])} 缺少「{data.catalog.slots[g.slot].name}」
        {g.alternatives.length>0&&<>，可换用 {names(g.alternatives)}</>}</p>)}
      {!!p.changes.changed.length&&<details open={p.changes.changed.length<=3}><summary>{p.changes.changed.length} 个输入会受影响</summary>
      {p.changes.changed.map(key=>{
        const s=data.catalog.slots[key];
        return <p key={key}>{names([s.consumer])} · {s.name}（{s.min?"必需":"可选"}）接线改变</p>;
      })}
      </details>}
    </article>
    {preview.stopIO&&<label><input type="checkbox" checked={stop} onChange={e=>halt(e.target.checked)}/>确认停止对象读写，仍可恢复接线。</label>}
    {preview.outbound&&<label><input type="checkbox" checked={consent} onChange={e=>allow(e.target.checked)}/>{preview.provider==="ai.personal"?t("选择自己的 API。每次发送前都要确认接收方和内容。"):t("选择 Co-Growth 云端解词。提交解词时会发送词句和主动勾选的上下文、提示。")}</label>}
    <div className="run-actions"><button onClick={back} disabled={busy}>取消</button>
      <button className="run-primary" disabled={busy||preview.stopIO&&!stop||preview.outbound&&!consent} onClick={()=>confirm(stop,consent)}><Check/>确认应用</button></div>
  </dialog>;
}
