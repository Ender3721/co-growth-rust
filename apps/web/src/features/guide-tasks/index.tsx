import {useEffect,useRef,useState} from "react";
import {Check,Compass,Link2,MapPin,Plus,Trash2,X} from "lucide-react";
import type {CanvasAccess} from "../canvas-workspace";
import {edit,type Progress,type Edit,type ProgressStore} from "./model";
import "./guide.css";
export {empty,edit,type Progress,type ProgressStore} from "./model";

export function GuideTasks({canvas,store}:{canvas:CanvasAccess;store:ProgressStore}){
  const [open,setOpen]=useState(false);
  const [data,update]=useState<Progress>();
  const [error,say]=useState("");
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState("");
  const [goal,changeGoal]=useState("");
  const [target,attach]=useState("");
  const [attempt,retry]=useState(0);
  const alive=useRef(false);
  useEffect(()=>{
    if(!open)return;
    alive.current=true;
    const ctl=new AbortController();
    say("");update(undefined);setBusy(false);
    attach(canvas.selection()[0]||"");
    void store.read(ctl.signal).then(p=>{
      if(!ctl.signal.aborted){update(p);changeGoal(p.goal);}
    }).catch(e=>{if(!ctl.signal.aborted)say(e.message||"读取任务失败");});
    return ()=>{alive.current=false;ctl.abort();};
  },[canvas,store,open,attempt]);
  async function apply(op:Edit){
    if(!data||busy)return;
    const next=edit(data,op);
    if(next===data){say("请填写任务，最多保留 500 项。");return;}
    setBusy(true);say("");
    try{
      await store.write(data.version,next);
      if(!alive.current)return;
      update(next);
      if(op.type==="add")setDraft("");
    }catch(e){if(alive.current)say(e instanceof Error?e.message:"保存任务失败");}
    finally{if(alive.current)setBusy(false);}
  }
  const close=()=>{
    if(busy)return;
    if((draft.trim()||data&&goal!==data.goal)&&!confirm("放弃尚未提交的目标或任务文字？"))return;
    setOpen(false);setDraft("");attach("");
  };
  if(!open)return <button type="button" className="guide-open" onClick={()=>setOpen(true)}><Compass size={16}/>任务引领</button>;
  const cards=canvas.cards();
  const titles=new Map(cards.map(c=>[c.id,c.title||"未命名卡片"]));
  function locate(node?:string){
    if(!node||!titles.has(node)){say("这个位置已移除，任务仍保留。请选择卡片重新关联。");return;}
    canvas.locate([node]);say("");
  }
  return <aside className="guide-tasks" aria-label="引领任务" onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape")close();}}>
    <header><strong>任务引领</strong>{data&&<small>{data.tasks.filter(t=>t.done).length} / {data.tasks.length}</small>}
      <button aria-label="退出引领" onClick={close} disabled={busy}><X size={16}/></button></header>
    {error&&<p role="alert">{error}<button onClick={()=>retry(n=>n+1)}>重新读取</button></p>}
    {data&&<>
      <form onSubmit={e=>{e.preventDefault();void apply({type:"goal",goal});}}>
        <input aria-label="引领目标" placeholder="这次要完成什么？" value={goal} maxLength={180} onChange={e=>changeGoal(e.target.value)}/>
        <button aria-label="保存引领目标" disabled={busy||goal===data.goal}><Check size={15}/></button>
      </form>
      <ol>{data.tasks.map(t=><li key={t.id}>
        <label><input type="checkbox" disabled={busy} checked={t.done} onChange={()=>void apply({type:"toggle",id:t.id})}/>{t.title}</label>
        <div>{t.node&&<button onClick={()=>locate(t.node)}><MapPin size={13}/>{titles.get(t.node)||"原位置已移除"}</button>}
          <button disabled={busy} title="关联当前选中的第一张卡片" aria-label="关联选区" onClick={()=>{
            const node=canvas.selection().find(k=>titles.has(k));
            if(node)void apply({type:"attach",id:t.id,node});else say("请先选中一张卡片。");
          }}><Link2 size={14}/></button>
          <button disabled={busy} aria-label="移除任务" title="移除任务，卡片保留" onClick={()=>void apply({type:"remove",id:t.id})}><Trash2 size={14}/></button>
        </div>
      </li>)}</ol>
      <form onSubmit={e=>{e.preventDefault();void apply({type:"add",title:draft,node:target||undefined});}}>
        <input aria-label="新任务" placeholder="添加下一步" value={draft} maxLength={240} onChange={e=>setDraft(e.target.value)}/>
        <button aria-label="添加任务" disabled={!draft.trim()||busy}><Plus size={16}/></button>
      </form>
      <select aria-label="关联卡片" value={target} onChange={e=>attach(e.target.value)}>
        <option value="">暂不关联</option>
        {cards.map(c=><option key={c.id} value={c.id}>{titles.get(c.id)}</option>)}
      </select>
    </>}
  </aside>;
}
