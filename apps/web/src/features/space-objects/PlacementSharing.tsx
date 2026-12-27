import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {ArrowRight,Copy,Link2,X} from "lucide-react";
import type {LinkPreview,LinkRequest,ObjectCommand,ObjectKind,SpaceObjectDetail} from "@co-growth/contracts/graph";
import {session} from "../../api";
import {t} from "../../i18n";
import {objectLabel,openReference} from "../object-relations";
import {UI} from "../presentation";
import {hostedLibrary,readSpaceObject} from "./repository";

type Write=Extract<ObjectCommand,{action:"link"}>;
export type PlacementAccess={
  object:(id:string,signal:AbortSignal)=>Promise<SpaceObjectDetail>;
  preview:(request:LinkRequest,signal:AbortSignal)=>Promise<LinkPreview>;
  commit:(cmd:Write,view:string,node?:string)=>Promise<void>;
};
export type PlacementTarget={id:string;kind:ObjectKind;placement:string;label:string};
type Props={
  team:string;view:string;target:PlacementTarget;access?:PlacementAccess;
  prepare:()=>Promise<number>;cancel:()=>void;done:()=>void;
};
type Plan={request:LinkRequest;preview:LinkPreview;version:number;item:SpaceObjectDetail};
const scope=(kind:ObjectKind)=>kind==="card"?t("正文、批注和附件"):kind==="graph"?t("节点和结构线"):t("画布的布局和组织");
const expired=()=>Error(t("位置或内容已变，请重新预览。"));

/** Resolve a single placement only on demand. The server chooses the direct
 * parent. A placement preview never submits the family's bulk link command. */
export function PlacementSharing({team,view,target,access,prepare,cancel,done}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [user]=useState(session.token);
  const [plan,show]=useState<Plan>();
  const [error,fail]=useState("");
  const [attempt,retry]=useState(0);
  const [busy,wait]=useState(false);
  const applying=useRef(false);
  const {id,placement,kind}=target;
  useLayoutEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    async function inspect(){
      await Promise.resolve();
      if(signal.aborted)return;
      const version=await prepare();
      if(signal.aborted)return;
      if(session.token!==user)throw expired();
      const item=await (access?access.object(id,signal):readSpaceObject(team,id,signal));
      if(item.id!==id||item.kind!==kind||item.teamId!==team||
         !item.positions.some(p=>p.canvasId===view&&p.placement===placement))throw expired();
      if(!item.linked&&!item.parent)throw Error(t("这个副本没有可同步的来源。"));
      const request:LinkRequest={object:id,mode:item.linked?"one":"rejoin",view,placement};
      const preview=await (access??hostedLibrary(team)).preview(request,signal);
      const selected=preview.choices.filter(o=>o.selected);
      const at=selected[0]?.positions[0];
      if(preview.count!==1||selected.length!==1||selected[0].id!==id||selected[0].version!==item.version||
         selected[0].positions.length!==1||at?.canvasId!==view||at.placement!==placement||
         preview.base!==(item.linked?id:item.parent)||!preview.choices.some(c=>c.id===preview.base)||session.token!==user)throw expired();
      if(!signal.aborted)show({version,item,request,preview});
    }
    void inspect().catch(e=>{if(!signal.aborted)fail(e instanceof Error?e.message:t("预览失败"));});
    return ()=>controller.abort();
  },[team,view,id,kind,placement,user,attempt]);
  async function apply(){
    if(!plan||applying.current)return;
    applying.current=true;wait(true);fail("");
    try {
      const version=await prepare();
      if(!dialog.current?.open||session.token!==user||version!==plan.version)throw expired();
      const cmd:Write={action:"link",request:plan.request,token:plan.preview.token};
      const node=plan.preview.choices.find(c=>c.selected)?.positions[0].nodeIds[0];
      if(access)await access.commit(cmd,view,node);
      else {
        const result=await hostedLibrary(team).write(cmd);
        if(result.count!==1||!result.changed?.includes(view))throw expired();
        if(session.token!==user||!dialog.current?.open)return;
        done();
        openReference({kind:"canvas",id:view,teamId:team,nodeId:node});
        return;
      }
      done();
    } catch(e) {
      show(undefined);fail(e instanceof Error?e.message:t("操作未完成"));
    } finally {applying.current=false;wait(false);}
  }
  const copy=plan?.item.linked;
  const Sync=<><Link2 size={16}/>{t("同步")}</>;
  const Independent=<><Copy size={16}/>{t("副本")}</>;
  const here=plan?.preview.choices.find(o=>o.selected);
  const parent=plan?.preview.choices.find(o=>!o.selected&&o.id===plan.preview.base);
  const places=copy?plan!.item.positions.filter(p=>p.canvasId!==view||p.placement!==placement):parent?.positions??[];
  return <dialog className="placement-sharing" ref={dialog} aria-labelledby="sharing-title"
    onCancel={event=>{event.preventDefault();if(!applying.current)cancel();}} onKeyDown={event=>event.stopPropagation()}>
    <header>
      <div><UI.Note>{objectLabel(kind)} · {scope(kind)}</UI.Note><UI.Heading id="sharing-title">{target.label}</UI.Heading></div>
      <UI.Button type="button" className="icon-button" disabled={busy} onClick={cancel} aria-label={t("关闭")}><X size={18}/></UI.Button>
    </header>
    <div className="sharing-body" aria-live="polite">
      {error?<UI.Body role="alert">{error}</UI.Body>:!plan?<UI.Body>{t("正在核对版本和位置…")}</UI.Body>:<>
        <div className="sharing-modes">
          <span><UI.Note>{t("当前")}</UI.Note>{copy?Sync:Independent}</span>
          <ArrowRight aria-hidden="true" size={17}/>
          <span><UI.Note>{t("确认后")}</UI.Note>{copy?Independent:Sync}</span>
        </div>
        <UI.Body>{copy?t("只在这里创建副本。以后在这里编辑，不会改动其他位置。"):
          t("这里将使用来源的最新版本。原副本保留在空间库，其他副本保持独立。")}</UI.Body>
        {parent&&here&&<div className="sharing-compare">
          {[here,parent].map(c=><article key={c.id}><UI.Note>{c===here?t("当前副本"):t("同步来源")} · v{c.version}</UI.Note>
            <strong>{c.title}</strong><UI.Body>{c.summary||t("暂无正文")}</UI.Body></article>)}
          {here.different&&<UI.Note className="sharing-difference">{here.changes.length?here.changes.slice(0,10).map(v=>t(v)).join(t("、")):t("两个版本的内容有差异")}</UI.Note>}
        </div>}
        {!places.length?<UI.Note>{t("目前没有其他同步位置。")}</UI.Note>:<details className="sharing-places" open={places.length<=4}>
          <summary>{copy?t("不受影响的其他位置（{0}）",places.length):t("以后一起更新的位置（{0}）",places.length)}</summary>
          {places.map(p=><span key={JSON.stringify([p.canvasId,p.placement])}>{p.title}</span>)}
        </details>}
      </>}
    </div>
    <footer>
      <UI.Button type="button" disabled={busy} onClick={cancel}>{t("取消")}</UI.Button>
      {error?<UI.Button type="button" className="sharing-confirm" onClick={()=>{fail("");retry(n=>n+1);}}>{t("重新预览")}</UI.Button>:
        plan&&<UI.Button type="button" className="sharing-confirm" disabled={busy} onClick={()=>void apply()}>
          {busy?t("正在保存…"):copy?t("仅此处改为副本"):t("仅此处恢复同步")}</UI.Button>}
    </footer>
  </dialog>;
}
