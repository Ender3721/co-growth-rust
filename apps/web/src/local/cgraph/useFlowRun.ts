import {useCallback,useEffect,useState} from "react";
import type {FlowFailure,FlowPlan,FlowReport,FlowRequest} from "@co-growth/contracts/graph";
import type {CanvasDraft} from "../../types";
import {t} from "../../i18n";
import {runFlow,type FileRef} from "./device";
import {currentPlan,flowInput,flowSource,scope} from "./flow";
import {describeFailure} from "./flowLabels";

export type Recording={request:FlowRequest;result:FlowReport};
type Attempt={draft:CanvasDraft;plan:FlowPlan;file:FileRef;automatic:boolean;feedback:boolean;key:string};
export type LiveRun={
  attempt:Attempt;draft:CanvasDraft;recording?:Recording;error?:string;problem?:FlowFailure;
};
function sourceKey(draft:CanvasDraft,plan:FlowPlan){
  return JSON.stringify(flowSource(draft,currentPlan(plan,draft)));
}

// A document is inert until Run. While the layer is open, only a change to
// the actual Rust inputs starts another computation. Never store the report
// on the file, the draft, or a shared workspace.
export function useFlowRun(file:FileRef,enabled:boolean){
  const [live,setLive]=useState<LiveRun>();
  const stop=useCallback(()=>setLive(undefined),[]);
  function start(draft:CanvasDraft,plan:FlowPlan,feedback=true){
    setLive({draft,attempt:{file,draft,plan,feedback,automatic:false,key:sourceKey(draft,plan)}});
  }
  const onDraft=useCallback((snapshot:CanvasDraft)=>{
    const draft=scope(snapshot);
    setLive(old=>{
      if(!old)return old;
      const prior=old.attempt;
      const key=sourceKey(draft,prior.plan);
      if(key===prior.key){
        // Refresh captions without cancelling, restarting or seeking the run.
        if(!draft.nodes.some((n,i)=>n.title!==old.draft.nodes[i]?.title))return old;
        return {...old,draft,error:old.problem?describeFailure(old.problem,draft):old.error};
      }
      return {draft,attempt:{...prior,draft,key,automatic:true}};
    });
  },[]);
  const active=enabled&&live?.attempt.file.id===file.id?live:undefined;
  const attempt=active?.attempt;
  useEffect(()=>{if(live&&!active)stop();},[live,active,stop]);
  useEffect(()=>{
    if(!attempt)return;
    const controller=new AbortController();
    const finish=(patch:Pick<LiveRun,"recording"|"problem"|"error">)=>{
      if(!controller.signal.aborted)setLive(v=>v?.attempt===attempt?
        {...v,...patch,error:patch.problem?describeFailure(patch.problem,v.draft):patch.error}:v);
    };
    const timer=window.setTimeout(async()=>{
      const {draft,plan}=attempt;
      try{
        const selected=currentPlan(plan,draft);
        if(!attempt.feedback)selected.edges=selected.edges.filter(e=>e.port!=="feedback");
        const request=flowInput(draft,selected);
        const result=await runFlow(attempt.file,request,controller.signal);
        if("code" in result)finish({problem:result});
        else finish({recording:{request,result}});
      }catch(e){
        finish({error:e instanceof Error&&e.message||t("运行失败，请检查节点和连线。")});
      }
    },attempt.automatic?280:0);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[attempt]);
  return {live:active,stop,start,onDraft:active?onDraft:undefined};
}
