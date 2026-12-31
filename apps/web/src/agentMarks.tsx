import {createContext, memo, useContext, useMemo, useRef, useState} from "react";
import {ArrowRight, CornerLeftUp, ChevronLeft, ChevronRight, UserRound, X} from "lucide-react";
import {t, useUiLanguage} from "./i18n";
import type {CanvasEdge, CanvasNode} from "./types";
import {conversation, speakerName, type Byline, type MessageByline, type Participation, type Speaker} from "./conversationMarks";
import "./agentMarks.css";

// The same cut is used at all three scales. Faces use opaque tints over a
// single silhouette so that zooming out never exposes seams between facets.
const outlines=[
  "3,9 8,3 20,3 25,9 14,26",
  "14,1 25,7 25,21 14,27 3,21 3,7",
  "14,2 27,23 1,23",
  "7,2 21,2 26,7 26,21 21,26 7,26 2,21 2,7",
  "14,1 19,8 27,11 22,18 22,26 14,23 6,26 6,18 1,11 9,8",
  "14,1 26,14 14,27 2,14"
].map(points=>points.split(" ").map(p=>p.split(",").map(Number)));
const faces=outlines.map(vertices=>{
  const inner=vertices.map(([x,y])=>[14+(x-14)*0.48,14+(y-14)*0.48]);
  const polygon=(points:number[][])=>points.map(p=>p.join(",")).join(" ");
  return {outline:polygon(vertices),table:polygon(inner),cuts:vertices.map((a,i)=>{
    const j=(i+1)%vertices.length,b=vertices[j];
    return {points:polygon([a,b,inner[j],inner[i]]),light:(a[0]+b[0]+2*(a[1]+b[1])-84)/74};
  })};
});

export const SpeakerGem=memo(function SpeakerGem({person}:{person:Speaker}){
  if(person.self)return <UserRound size={18} className="speaker-gem" aria-hidden="true"/>;
  const shape=faces[person.cut];
  return <svg viewBox="0 0 28 28" width="22" height="22" className="speaker-gem" aria-hidden="true" focusable="false" style={{color:person.color}}>
    <polygon points={shape.outline} fill="currentColor" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round"/>
    {shape.cuts.map((cut,i)=><polygon key={i} points={cut.points} fill={cut.light>0?"#0d1328":"white"} opacity={Math.abs(cut.light)}/>)}
    <polygon points={shape.table} fill="white" fillOpacity=".15" stroke="white" strokeOpacity=".54" strokeWidth=".85"/>
  </svg>;
});

const display=(p:Speaker)=>p.key.startsWith("archive:")?t("{0}（原署名）",p.name):speakerName(p);
export function RoomByline({line}:{line:Byline}){
  const {from,to}=line;
  if(!from)return null;
  const author=display(from);
  const target=to.map(display).join("、");
  return <span className="speaker-route" title={target?author+" → "+target:author}>
    <SpeakerGem person={from}/><bdi>{author}</bdi>
    {to.length>0&&<><ArrowRight size={14} aria-hidden="true"/><span className="speaker-sr">{t("发给")}</span>
      {to.map(p=><SpeakerGem key={p.key} person={p}/>)}<bdi>{target}</bdi></>}
  </span>;
}

export const RoomMessages=createContext<readonly MessageByline[]>([]);
type Direction="sent"|"received";
type Focus={key:string;direction:Direction};
export function useConversation(nodes:CanvasNode[],edges:CanvasEdge[],canvasId:string) {
  const messages=useContext(RoomMessages);
  const {lines,people}=useMemo(()=>conversation(nodes,edges,messages),[nodes,edges,messages]);
  const [selected,set]=useState<(Focus & {canvasId:string})>();
  const active=selected?.canvasId===canvasId?people.get(selected.key):undefined;
  const direction=selected?.direction??"sent";
  const ids=active?.[direction];
  const matches=useMemo(()=>ids?.length?new Set(ids):undefined,[ids]);
  const choose=(focus?:Focus)=>set(focus?{...focus,canvasId}:undefined);
  return {lines,people,active:matches?active:undefined,direction,matches,choose};
}

export function SpeakerGuide({view,locate,selection}:{view:ReturnType<typeof useConversation>;locate:(id:string)=>void;selection:string[]}){
  useUiLanguage();
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const [current,move]=useState<string>();
  const {people,active,direction,choose}=view;
  if(!people.size)return null;
  const parent=selection.length===1?view.lines.get(selection[0])?.parent:undefined;
  const members=Array.from(people.values());
  const ids=active?.[direction]??[];
  const index=current?ids.indexOf(current):-1;
  const step=(delta:number)=>{
    const id=ids[index<0?(delta===1?0:ids.length-1):(index+delta+ids.length)%ids.length];
    move(id);locate(id);
  };
  const close=()=>{dialog.current?.close(); trigger.current?.focus({preventScroll:true});};
  const clear=()=>{choose();move(undefined);close();};
  const filter=(member:Participation,side:Direction)=>{
    choose({key:member.person.key,direction:side});move(undefined);close();
  };
  const verb=direction==="sent"?t("发出"):t("收到");
  const label=active?display(active.person)+" · "+verb:t("按发言人查看");
  return <div className="speaker-guide nodrag nopan nowheel" onDoubleClick={e=>e.stopPropagation()}>
    <button className="speaker-open" type="button" ref={trigger} aria-haspopup="dialog" title={label} aria-label={label}
      onClick={()=>dialog.current?.showModal()}>
      <span className="speaker-swatches">{(active?[active]:members.slice(0,4)).map(m=><SpeakerGem person={m.person} key={m.person.key}/>)}</span>
      <span className="speaker-name">{active?(active.person.code||display(active.person)):t("发言人")}</span>
      {active&&<span className="speaker-verb">{verb}</span>}<small aria-live="polite">{active?(index>=0?(index+1)+"/":"")+ids.length:people.size}</small>
    </button>
    {parent&&view.lines.has(parent)&&<button type="button" title={t("查看上文")} aria-label={t("查看上文")} onClick={()=>locate(parent)}><CornerLeftUp size={16}/></button>}
    {active&&<>
      <button type="button" aria-label={t("上一张匹配卡片")} title={t("上一张匹配卡片")} onClick={()=>step(-1)}><ChevronLeft size={16}/></button>
      <button type="button" aria-label={t("下一张匹配卡片")} title={t("下一张匹配卡片")} onClick={()=>step(1)}><ChevronRight size={16}/></button>
      <button type="button" aria-label={t("取消强调")} title={t("取消强调")} onClick={clear}><X size={16}/></button>
    </>}
    <dialog onKeyDown={e=>e.stopPropagation()} ref={dialog} className="speaker-picker" aria-label={t("按发言人查看")} onClick={e=>{if(e.target===dialog.current)close();}}>
      <div>
        <div className="speaker-top"><strong>{t("按发言人查看")}</strong>
          <button type="button" onClick={close} aria-label={t("关闭")}><X size={18}/></button>
        </div>
        <p>{t("卡片底色跟随发言人，箭头指向收件人。选一个数字，强调对应的卡片。")}</p>
        <div className="speaker-grid"><span>{t("发言人")}</span><span>{t("发出")}</span><span>{t("收到")}</span></div>
        {members.map(m=><div key={m.person.key} className="speaker-grid">
          <strong><SpeakerGem person={m.person}/><bdi>{display(m.person)}</bdi></strong>
          {(["sent","received"] as const).map(side=><button type="button" key={side}
            disabled={!m[side].length} aria-pressed={m===active&&direction===side}
            aria-label={[display(m.person),side==="sent"?t("发出"):t("收到"),m[side].length].join(" ")}
            onClick={()=>filter(m,side)}>{m[side].length||"–"}</button>)}
        </div>)}
        {Array.from(view.lines.values()).some(l=>l.inferred)&&<p>{t("旧记录按标题和回复连线推断。“我”和“Me”只表示原署名。")}</p>}
        {members.some(m=>m.person.key.startsWith("local:"))&&<p>{t("本地会话按署名区分。同名会话共用标记，署名不代表身份认证。")}</p>}
        {active&&<button className="speaker-clear" type="button" onClick={clear}>{t("取消强调")}</button>}
      </div>
    </dialog>
  </div>;
}
