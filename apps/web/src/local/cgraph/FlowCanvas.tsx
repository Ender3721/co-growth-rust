import {useEffect,useLayoutEffect,useMemo,useState,type ReactNode} from "react";
import {ChevronLeft,Focus,ListTree,Pause,Play,RotateCcw,Settings2,SkipForward,X} from "lucide-react";
import {CanvasLayer,type WireGeometry} from "../../features/canvas-workspace";
import {t} from "../../i18n";
import {FlowCard,type PickOrder} from "./FlowCard";
import {FlowWire,Progress,arrival,midpoint} from "./FlowWire";
import {frameAt,timeline} from "./timeline";
import type {LiveRun} from "./useFlowRun";
import "./flowCanvas.css";

type Props={
  children:ReactNode;live?:LiveRun;blocked:boolean;saving:boolean;
  close:()=>void;inspect:(round:number)=>void;settings:()=>void;
  choose:PickOrder;toggle:()=>void;locate:(ids:string[])=>void;
};
const rates=[.5,1,2,4] as const;
const reduced=()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function FlowCanvas({live,children,blocked,saving,choose,close,inspect,settings,toggle,locate}:Props){
  const recording=live?.recording;
  const play=useMemo(()=>recording?timeline(recording):null,[recording]);
  const [cursor,seek]=useState({play,index:0,running:false,finished:false,delivered:false});
  const [speed,setSpeed]=useState(1);
  const {index,running,finished,delivered}=cursor;
  const count=play?.steps.length??0;
  const step=play===cursor.play?play?.steps[index]:undefined;
  const frame=useMemo(()=>play&&step?frameAt(play,index,delivered):null,[play,step,index,delivered]);
  const clock=useMemo(()=>new Progress(),[play,index,finished]);
  useLayoutEffect(()=>{
    if(play!==cursor.play)seek({play,index:0,running:!!play&&!reduced(),finished:false,delivered:reduced()});
  },[play,cursor.play]);
  const jump=(value:number)=>seek({play,index:value,running:false,finished:false,delivered:true});
  useLayoutEffect(()=>{
    if(!step)return;
    if(!running||blocked){
      // A stepped snapshot centres the value. A pause freezes the exact point.
      if(!clock.started)clock.paint(midpoint);
      return;
    }
    const slow=step.feedback?1400:step.packets.size?1080:740;
    const ms=Math.max(220,slow*Math.min(1,42/count))/speed;
    const still=reduced();
    let id=0,last=0,elapsed=clock.value;
    const tick=(time:number)=>{
      const previous=elapsed;
      if(last)elapsed+=Math.min(100,time-last)/ms;
      last=time;
      clock.paint(still?midpoint:Math.min(1,elapsed));
      if(step.packets.size&&previous<arrival&&elapsed>=arrival){
        seek(old=>old.play===play&&old.index===index&&!old.delivered?{...old,delivered:true}:old);
        id=requestAnimationFrame(tick);
      }else if(elapsed<1)id=requestAnimationFrame(tick);
      else if(index+1<count)seek({play,index:index+1,running:true,finished:false,delivered:still});
      else seek({play,index,running:false,finished:true,delivered:true});
    };
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[play,step,count,index,clock,running,speed,blocked]);
  useEffect(()=>{
    if(!live||blocked)return;
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape"||e.defaultPrevented||e.isComposing||document.querySelector("dialog[open]"))return;
      if((e.target as HTMLElement)?.closest?.("textarea,select,input,[contenteditable=true],[role=menu]"))return;
      close();
    };
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[live,blocked,close]);

  const layer=useMemo(()=>!play||!frame?null:{
    card(id:string){
      const card=frame.cards.get(id);
      return card?<FlowCard card={finished?{...card,active:false,incoming:undefined,pairs:undefined}:card}
        id={id} choose={choose} saving={saving}/>:null;
    },
    wire(geometry:WireGeometry){
      const line=play.wires.get(geometry.id);
      if(!line)return null;
      return <FlowWire {...geometry} line={line} clock={clock} packet={finished?undefined:frame.step.packets.get(geometry.id)}/>;
    }
  },[play,frame,choose,saving,clock,finished]);

  const round=frame?.step.round??0;
  const current=frame?.step;
  const caption=current&&live?.draft.nodes.find(n=>n.id===current.node.id)?.title||current?.node.id;
  const label=finished?t("回放"):running?t("暂停"):t("继续");
  const limited=play?.result.stop==="limit";
  return <CanvasLayer.Provider value={layer}>
    {children}
    {live&&<aside className="cg-player" aria-label={t("活图运行")} data-paused={!running||blocked} data-finished={finished}
      onKeyDown={e=>{if(e.key!=="Escape")e.stopPropagation();}}>
      {play&&frame?<div className="cg-player-controls">
        <button className="cg-play" aria-label={label} onClick={()=>{
          if(finished)seek({play,index:0,running:true,finished:false,delivered:reduced()});
          else seek({...cursor,running:!running});
        }}>{running?<Pause/>:finished?<RotateCcw/>:<Play/>}<span>{label}</span></button>
        <button className="cg-prev" title={t("上一步")} aria-label={t("上一步")} disabled={!index} onClick={()=>jump(index-1)}><ChevronLeft/></button>
        <button className="cg-next" title={t("单步")} aria-label={t("单步")} disabled={index+1>=count} onClick={()=>jump(index+1)}>
          <SkipForward/><span>{t("单步")}</span>
        </button>
        <div className="cg-player-position">
          <div>
            <span aria-live="polite">{t("第 {0} / {1} 轮",round+1,play.result.rounds.length)}</span>
            <button className="cg-focus" title={finished?t("定位全部运行节点"):t("定位当前步骤")} aria-label={finished?t("定位全部运行节点"):t("定位当前步骤")}
              onClick={()=>{
                const {node,packets}=frame.step;
                seek({...cursor,running:false});
                locate(finished?[...play.ops.keys()]:[node.id,...[...packets.keys()].map(id=>play.wires.get(id)!.target)]);
              }}>
              <Focus/><span>{finished?(limited?t("部分结果"):t("已完成")):current?.feedback?t("下一轮反馈"):caption}</span>
            </button>
          </div>
          <input aria-label={t("播放进度")} type="range" min="1" max={count} step="1" value={index+1} disabled={count===1}
            onChange={e=>jump(e.target.valueAsNumber-1)} aria-valuetext={t("第 {0} / {1} 步",index+1,count)}/>
        </div>
        <select className="cg-play-rate" aria-label={t("播放速度")} value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
          {rates.map(n=><option key={n} value={n}>{n}×</option>)}
        </select>
        {live.attempt.plan.edges.some(e=>e.port==="feedback")&&<button className="cg-toggle-back" aria-label={t("反馈")} aria-pressed={live.attempt.feedback}
          disabled={saving} onClick={toggle} title={t("仅在本次运行中启用反馈，不更改接线。")}>
          <i aria-hidden="true"/>{t("反馈")}
        </button>}
        <button className="cg-trace" aria-label={t("运行详情")} title={t("运行详情")} onClick={()=>{seek({...cursor,running:false});inspect(round);}}>
          <ListTree/><span>{t("详情")}</span>
        </button>
      </div>:live.error?<><span role="alert">{live.error}</span>
        <button onClick={settings}><Settings2/>{t("节点与连线")}</button></>:<span role="status">{t("正在本机运行…")}</span>}
      <button className="cg-stop" aria-label={t("退出运行")} title={t("退出运行")} onClick={close}><X/></button>
    </aside>}
  </CanvasLayer.Provider>;
}
