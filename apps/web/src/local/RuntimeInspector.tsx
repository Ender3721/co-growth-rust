import {ArrowLeftRight,Check,ChevronRight,Plus,Power,RotateCcw,Trash2,Unplug} from "lucide-react";
import {compatible,layers,phase,type Apply,type Change,type Impact,type Runtime} from "./runtime";
import {useState} from "react";

type Props={data:Runtime;focus:string;choose:(id:string)=>void;edit:Apply;scope:string;open:(id:string)=>void};
export function Inspector({data:r,focus:id,choose,edit,scope,open}:Props){
  const {modules,slots}=r.catalog;
  const mod=modules[id];
  const on=r.device.installed[id];
  const hidden=r.space.disabled.includes(id);
  const inputs=Object.values(slots).filter(s=>s.consumer===id);
  const outputs=Object.values(slots).filter(s=>r.device.links[s.id]?.includes(id));
  const candidates=Object.values(slots).filter(s=>compatible(mod,s)&&!r.device.links[s.id]?.includes(id)&&s.consumer in r.device.installed);
  if(!mod)return null;
  return <section className="run-info">
    <div className="run-kicker">{mod.scope} · {layers[mod.layer]} · {mod.location==="cloud"?"云端":"本机"}</div>
    <h2>{mod.name}</h2><p>{mod.task}</p>
    <small>{phase(r,id)} · {mod.id}</small>
    {mod.layer!=="core"&&<div className="run-actions">
      {on===undefined?<button onClick={()=>edit({op:"install",id})}><Plus/>加入本机</button>:<>
        <button onClick={()=>edit({op:on?"disable":"enable",id})}><Power/>{on?"关闭":"启用"}本机实现</button>
        <button onClick={()=>edit({op:"uninstall",id})}><Trash2/>卸载</button>
      </>}
    </div>}
    {mod.spaceOption&&<button className="run-feature" role="switch" aria-checked={!hidden} onClick={()=>edit({op:"feature",id,enabled:hidden})}>
      <span>{scope} · {hidden?"未启用":"已启用"}</span><i/></button>}
    <h3>提供能力</h3>
    {mod.offers.map(p=><p key={p.capability}>{p.capability} v{p.version}<br/><code>{p.input} → {p.output}</code></p>)}
    {inputs.length>0&&<h3>所需能力</h3>}
    {inputs.map(s=>{
      const choices=Object.values(modules).filter(m=>compatible(m,s));
      const gap=r.report.gaps.find(g=>g.slot===s.id);
      return <div className="run-port" key={s.id}>
        <strong>{s.protocol.capability} v{s.protocol.version}</strong><small>{s.min?"必需":"可选"} · 最多 {s.max} 个</small>
        {gap&&<p>{s.min?"缺少能力，暂停此功能":"增强入口未启用"}</p>}
        {choices.map(m=>{
          const connected=r.device.links[s.id]?.includes(m.id);
          return <div key={m.id} className="run-row">
            <button onClick={()=>choose(m.id)}>{m.name}<ChevronRight/></button>
            <button onClick={()=>edit({op:connected?"disconnect":"connect",slot:s.id,id:m.id})} disabled={!connected&&!r.device.installed[m.id]}>
              {connected?<Unplug/>:<ArrowLeftRight/>}{connected?"断开":r.device.links[s.id]?.length?"换用":"接入"}</button>
          </div>;
        })}
      </div>;
    })}
    {outputs.length>0&&<><h3>直接使用方</h3>{outputs.map(s=><button key={s.id} onClick={()=>choose(s.consumer)}>
      {modules[s.consumer].name} · {s.min?"必需":"可选"}<ChevronRight/></button>)}</>}
    {candidates.length>0&&on&&<><h3>可以接入</h3>{candidates.map(s=><div key={s.id} className="run-row">
      <button onClick={()=>choose(s.consumer)}>{modules[s.consumer].name} · {s.protocol.capability}<ChevronRight/></button>
      <button onClick={()=>edit({op:"connect",slot:s.id,id})}>{r.device.links[s.id]?.length?"换用":"接入"}</button>
    </div>)}</>}
    <h3>状态归属</h3><p>{mod.owns}</p><p>{mod.fallback}</p>
    {mod.outbound.length>0&&<p>仅发送 {mod.outbound.join("、")}</p>}
    <h3>源码与验收</h3><code>{mod.entry}</code><code>{mod.verify}</code>
    <div className="run-actions"><button onClick={()=>open(id)}><RotateCcw/>回到对应功能</button></div>
  </section>;
}

export function Review({data,preview,operation,back,confirm,busy}:{data:Runtime;preview:Impact;operation:Change;
 back:()=>void;confirm:(stop:boolean,consent:boolean)=>void;busy:boolean}){
  const [stop,halt]=useState(false),[consent,allow]=useState(false);
  const names=(ids:string[])=>ids.map(id=>data.catalog.modules[id]?.name||id).join("、");
  const mode="op" in operation?({enable:"启用",disable:"关闭",uninstall:"卸载",install:"加入",connect:"接入",disconnect:"断开",defaults:"恢复默认",feature:("enabled" in operation&&operation.enabled)?"开启空间功能":"关闭空间功能"})[operation.op]:"恢复上次配置";
  return <div className="run-shade"><section className="run-review" role="alertdialog" aria-label="确认影响范围">
    <h2>{mode}{"id" in operation&&" · "+names([operation.id])}</h2>
    <p>{preview.device?"本机配置，影响使用它的空间。":"仅对当前空间生效。"} 已有对象和历史记录会保留。</p>
    {preview.impact.map(p=><article key={p.space}>
      <strong>{p.name}</strong>
      {!!p.changes.stopped.length&&<p>将暂停　{names(p.changes.stopped)}</p>}
      {!!p.changes.resumed.length&&<p>将启用　{names(p.changes.resumed)}</p>}
      {p.changes.changed.map(key=>{
        const s=data.catalog.slots[key];
        return <p key={key}>{names([s.consumer])} · {s.name}（{s.min?"必需":"可选"}）接线改变</p>;
      })}
      {p.gaps.map(g=>g.alternatives.length>0&&<p key={g.slot}>可替换为 {names(g.alternatives)}</p>)}
    </article>)}
    {preview.stopIO&&<label><input type="checkbox" checked={stop} onChange={e=>halt(e.target.checked)}/>确认停止对象读写，仍可恢复接线。</label>}
    {preview.outbound&&<label><input type="checkbox" checked={consent} onChange={e=>allow(e.target.checked)}/>选择 Co-Growth 云端解词。提交解词时会发送词句和主动勾选的上下文、提示。</label>}
    <div className="run-actions"><button onClick={back} disabled={busy}>取消</button>
      <button className="run-primary" disabled={busy||preview.stopIO&&!stop||preview.outbound&&!consent} onClick={()=>confirm(stop,consent)}><Check/>确认应用</button></div>
  </section></div>;
}
