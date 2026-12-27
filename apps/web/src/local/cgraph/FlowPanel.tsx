import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {Play,RotateCw,Save,Settings2,Workflow,X} from "lucide-react";
import {flowPlanSchema,type FlowFailure,type FlowPlan,type FlowReport,type FlowRequest} from "@co-growth/contracts/graph";
import {t} from "../../i18n";
import type {CanvasDraft} from "../../types";
import {runFlow,type FileRef} from "./device";
import {currentPlan,flowInput} from "./flow";
import {describeFailure} from "./flowLabels";
import {FlowSettings} from "./FlowSettings";
import {FlowTrace} from "./FlowTrace";
import "./flow.css";

type Props={
  draft:CanvasDraft;file:FileRef;initial:FlowPlan|undefined;close:()=>void;settings:boolean;
  apply:(plan:FlowPlan)=>void;save:()=>Promise<boolean>;modified:boolean;saving:boolean;
};
export function FlowPanel({draft,file,initial,close,apply,save,modified,saving,settings}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [plan,setPlan]=useState<FlowPlan>(()=>initial?currentPlan(initial,draft):{version:1,nodes:[],edges:[]});
  const [report,setReport]=useState<{request:FlowRequest;result:FlowReport}>();
  const [error,tell]=useState(""),[problem,identify]=useState<FlowFailure>();
  const [note,notify]=useState("");
  // The settings button never runs a graph. Run on an unconfigured graph
  // opens the editor without guessing operations from titles or labels.
  const [run,start]=useState(!settings&&plan.nodes.length?1:0);
  const busy=run!==0&&!report;
  const changed=!!initial&&JSON.stringify(currentPlan(initial,draft))!==JSON.stringify(plan);
  const title=t("活图运行");
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  useEffect(()=>{
    if(!run||report)return;
    const controller=new AbortController(),{signal}=controller;
    void Promise.resolve().then(async()=>{
      if(signal.aborted)return;
      const request=flowInput(draft,plan);
      const result=await runFlow(file,request,signal);
      if(signal.aborted)return;
      if("code" in result){
        identify(result);tell(describeFailure(result,draft));start(0);
      }else setReport({request,result});
    }).catch(e=>{
      if(signal.aborted)return;
      tell(e instanceof Error?e.message:t("运行失败，请检查节点和连线。"));start(0);
    });
    return ()=>controller.abort();
  },[run,report,plan,file,draft]);
  function commit(){
    if(!initial)return false;
    if(!flowPlanSchema.safeParse(plan).success){
      tell(t("一次最多运行 64 个节点、256 条连线，输入合计不超过 64 KB。"));return false;
    }
    if(changed)apply(plan);
    return true;
  }
  function execute(){
    if(!commit())return;
    tell("");notify("");identify(undefined);setReport(undefined);start(n=>n+1);
  }
  async function saveFile(){
    if(busy||saving||!commit())return;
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
        busy?<p role="status">{t("正在本机运行…")}</p>:
        report?<FlowTrace draft={draft} request={report.request} report={report.result}/>:
          <fieldset className="cg-flow-fields" disabled={saving}><FlowSettings draft={draft} plan={plan} change={value=>{setPlan(value);tell("");notify("");identify(undefined);}} problem={problem}/></fieldset>}
    </div>
    {error&&<p className="cg-flow-error" role="alert">{error}</p>}
    <footer>
      <span role="status">{saving?t("正在保存…"):note||((modified||changed)?t("未保存"):"")}</span>
      {initial&&!busy&&<>
        {(modified||changed)&&<button disabled={saving} onClick={()=>void saveFile()}><Save size={15}/>{t("保存文件")}</button>}
        {report?<button disabled={saving} onClick={()=>{setReport(undefined);start(0);notify("");}}><Settings2 size={16}/>{t("节点与连线")}</button>:
          <button disabled={saving} onClick={()=>{if(commit())close();}}>{changed?t("应用并返回"):t("返回画布")}</button>}
        {!!draft.nodes.length&&<button disabled={saving||!plan.nodes.length} className="cg-primary" onClick={execute}>
          {report?<RotateCw size={15}/>:<Play size={15}/>}{report?t("重新运行"):changed?t("应用并运行"):t("运行")}
        </button>}
      </>}
    </footer>
  </dialog>;
}
