import {t} from "../i18n";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {X} from "lucide-react";
import {post} from "../api";
import {buildTextPointCanvas} from "../textPoints";
import type {CanvasAccess} from "../features/canvas-workspace";
import {failure} from "./repository";

type Mode="quick"|"guide";
type Props={canvas:CanvasAccess;beforeOpen:()=>void;quick:boolean;guide:boolean;tasks?:()=>void};
const prompts={quick:"极速问答",guide:"学习引领"};

export function CanvasModes({canvas,beforeOpen,quick,guide,tasks}:Props){
  const [mode,open]=useState<Mode>();
  const [inputs,edit]=useState({quick:"",guide:""}),[results,show]=useState({quick:"",guide:""});
  const [busy,wait]=useState(false),[error,tell]=useState("");
  const dialog=useRef<HTMLDialogElement>(null),controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(!mode)return;
    const current=dialog.current!;
    current.showModal();
    return ()=>{current.close();controller.current?.abort();};
  },[mode]);
  function close(){open(undefined);wait(false);tell("");}
  function start(mode:Mode){
    beforeOpen();tell("");
    const selected=canvas.selection();
    const titles=canvas.cards().filter(card=>selected.includes(card.id)).map(card=>card.title).filter(Boolean).join("、");
    if(titles&&!inputs[mode])edit({...inputs,[mode]:titles.slice(0,4000)});
    open(mode);
  }
  async function submit(mode:Mode){
    if(busy)return;
    const question=inputs[mode].trim();
    if(!question)return;
    const abort=new AbortController();
    controller.current=abort;wait(true);tell("");
    try{
      const answer=await post<{content:string}>("/session/canvas-reply",{question,guide:mode==="guide"},{signal:abort.signal});
      if(!abort.signal.aborted)show({...results,[mode]:answer.content});
    }catch(e){if(!abort.signal.aborted)tell(failure(e));}
    finally{if(!abort.signal.aborted)wait(false);}
  }
  function insert(mode:Mode){
    const content=results[mode].trim();
    try{
      const draft=buildTextPointCanvas(inputs[mode],mode==="quick"?[content]:content.split(/\n+/).filter(x=>x.trim()));
      if(mode==="quick")draft.nodes[0].title=inputs.quick.trim().slice(0,120);
      if(!canvas.insertDocument)throw Error("请先打开可编辑的画布。");
      canvas.insertDocument(draft);close();
    }catch(e){tell(failure(e));}
  }
  return <>
    {quick&&<button type="button" aria-pressed={mode==="quick"} title={t("使用本机模型快速简答")} onClick={()=>start("quick")}>{t("极速")}</button>}
    {guide&&<button type="button" aria-pressed={mode==="guide"} title={t("将学习目标拆成步骤")} onClick={()=>start("guide")}>{t("引领")}</button>}
    {mode&&createPortal(<dialog className="lc-panel lc-assist" aria-label={prompts[mode]} ref={dialog}
        onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()}>
      <header><h2>{prompts[mode]}</h2><button aria-label="关闭" onClick={close}><X size={17}/></button></header>
      {mode==="guide"&&tasks&&<button className="lc-back" onClick={()=>{close();tasks();}}>查看任务与进度</button>}
      <label className="lc-field">{mode==="quick"?"问题":"学习目标"}
        <textarea autoFocus value={inputs[mode]} maxLength={4000} rows={3} disabled={busy} onChange={e=>{
          edit({...inputs,[mode]:e.target.value});show({...results,[mode]:""});tell("");
        }}/></label>
      {quick&&<><p className="lc-muted">只把上面的文字交给本机模型，不联网检索。</p>
        <button disabled={busy||!inputs[mode].trim()} className="lc-primary" onClick={()=>void submit(mode)}>{busy?"生成中…":mode==="quick"?"快速回答":"生成步骤"}</button></>}
      {error&&<p role="alert">{error}</p>}
      {(mode==="guide"||results[mode])&&<>
        <label className="lc-field">{mode==="guide"?"学习步骤，每行一步":"回答"}
          <textarea rows={6} maxLength={12000} value={results[mode]} disabled={busy}
            placeholder={mode==="guide"?"可手动输入，确认后按顺序生成卡片":""}
            onChange={e=>show({...results,[mode]:e.target.value})}/></label>
        <button disabled={busy||!results[mode].trim()} className="lc-primary" onClick={()=>insert(mode)}>放入画布</button>
      </>}
    </dialog>,document.body)}
  </>;
}
