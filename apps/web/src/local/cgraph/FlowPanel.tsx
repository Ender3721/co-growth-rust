import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {Play,RotateCw,Save,Settings2,Workflow,X} from "lucide-react";
import {flowPlanSchema,type FlowFailure,type FlowPlan} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";
import {currentPlan} from "./flow";
import {flowView,type FlowStructure} from "./flowStructures";
import type {Recording} from "./useFlowRun";
import {FlowSettings} from "./FlowSettings";
import {FlowTrace} from "./FlowTrace";
import "./flow.css";

type Props={
  draft:CanvasDraft;initial:FlowPlan|undefined;close:()=>void;recording?:Recording;round?:number;
  activeRoot?:string;run:(group:FlowStructure)=>void;issue?:{error?:string;problem?:FlowFailure};
  apply:(plan:FlowPlan)=>void;save:()=>Promise<boolean>;modified:boolean;saving:boolean;
};
export function FlowPanel({draft,initial,close,apply,save,modified,saving,recording,round,run,activeRoot,issue}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [plan,setPlan]=useState<FlowPlan>(()=>initial?currentPlan(initial,draft):{version:1,nodes:[],edges:[]});
  const [report,setReport]=useState(recording);
  const [root,pick]=useState(activeRoot);
  const view=useMemo(()=>flowView(draft,plan),[draft,plan]);
  const selected=(root&&view.roots.get(view.members.get(root)??root))||view.groups[0];
  const [error,tell]=useState(issue?.error??""),[problem,identify]=useState(issue?.problem);
  const [note,notify]=useState("");
  const changed=!!initial&&JSON.stringify(currentPlan(initial,draft))!==JSON.stringify(plan);
  const title=t("活图运行");
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  function commit(){
    if(!initial)return false;
    if(!flowPlanSchema.safeParse(plan).success){
      tell(t("一次最多运行 64 个节点、256 条连线，输入合计不超过 64 KB。"));return false;
    }
    if(changed)apply(plan);
    return true;
  }
  function execute(){
    if(!selected||!commit())return;
    run(selected);
  }
  async function saveFile(){
    if(saving||!commit())return;
    notify(await save()?t("文件已保存"):t("未能保存，请关闭面板查看文件提示。"));
  }
  // Replacing the action buttons can move focus to document.body in WebView2.
  // Keep the next keyboard action in the active dialog, including Ctrl+S.
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    if(dialog.open&&!dialog.contains(document.activeElement))
      dialog.querySelector<HTMLButtonElement>("header button")?.focus({preventScroll:true});
    const key=(event:KeyboardEvent)=>{
      if(!dialog.open||!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=="s")return;
      event.preventDefault();event.stopImmediatePropagation();
      if(!event.repeat&&!event.shiftKey)void saveFile();
    };
    window.addEventListener("keydown",key,true);
    return ()=>window.removeEventListener("keydown",key,true);
  });
  return <dialog className="cg-file-prompt cg-flow" ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();if(!saving)close();}}
    onKeyDown={e=>e.stopPropagation()}>
    <header>
      <div><Workflow size={19}/>{title}</div>
      <button aria-label={t("关闭面板")} disabled={saving} onClick={close}><X size={18}/></button>
    </header>
    <div className="cg-flow-body">
      {!initial?<p role="alert">{t("当前版本无法识别这份运行设置。仍可编辑图文档，原设置会保留。")}</p>:
        report?<FlowTrace draft={draft} request={report.request} report={report.result} initialRound={round}/>:
          <fieldset className="cg-flow-fields" disabled={saving}><FlowSettings draft={draft} plan={plan} change={value=>{setPlan(value);tell("");notify("");identify(undefined);}} problem={problem}/></fieldset>}
    </div>
    {error&&<p className="cg-flow-error" role="alert">{error}</p>}
    {view.groups.length>1&&<div className="cg-flow-scope">
      {report?<strong>{selected.name}</strong>:<label>{t("运行结构")}
        <select value={selected.root} disabled={saving} onChange={e=>pick(e.target.value)}>
          {view.groups.map((group,i)=><option key={group.root} value={group.root}>{i+1} · {group.name}</option>)}
        </select>
      </label>}
    </div>}
    <footer>
      <span role="status">{saving?t("正在保存…"):note||((modified||changed)?t("未保存"):"")}</span>
      {initial&&<>
        {(modified||changed)&&<button disabled={saving} onClick={()=>void saveFile()}><Save size={15}/>{t("保存文件")}</button>}
        {report?<button disabled={saving} onClick={()=>{setReport(undefined);notify("");}}><Settings2 size={16}/>{t("节点与连线")}</button>:
          <button disabled={saving} onClick={()=>{if(commit())close();}}>{changed?t("应用并返回"):t("返回画布")}</button>}
        {!!draft.nodes.length&&<button disabled={saving||!selected} className="cg-primary" onClick={execute}>
          {report?<RotateCw size={15}/>:<Play size={15}/>}{report?t("重新运行"):changed?t("应用并运行"):t("运行")}
        </button>}
      </>}
    </footer>
  </dialog>;
}
