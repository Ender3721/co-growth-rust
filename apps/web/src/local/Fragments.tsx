import {useRef,useState} from "react";
import {t} from "../i18n";
import {branchPositions,review,type Row} from "./review";
import type {Commit,Piece,Relation} from "./draft";
import "./fragments.css";

type Props={
  rows:Row[];update:(rows:Row[])=>void;back:()=>void;
  organize:(items:Piece[])=>Relation[];busy:boolean;commit:Commit
};

function Outline({sources,links,focus}:{sources:number[];links:Relation[];focus:(source:number)=>void}){
  const count=sources.length;
  if(count<2)return null;
  const star=links.every(e=>e.from===0);
  const points=branchPositions(count,links)??sources.map((_,i)=>({
    col:star?Number(i>0):i,row:star?(i===0?(count-2)/2:i-1):0
  }));
  const width=Math.max(...points.map(p=>p.col))*62+42;
  const height=Math.max(...points.map(p=>p.row))*44+42;
  return <div className="lc-outline" role="group" aria-label={t("连线预览")}>
    <div style={{width,height}}>
      <svg width={width} height={height} aria-hidden="true">
        {links.map(({from,to},i)=>{
          const a=points[from],b=points[to];
          const x=a.col*62+21,y=a.row*44+21,end=b.col*62+21,by=b.row*44+21;
          return <path key={i} d={`M${x} ${y} C${x+37} ${y} ${end-37} ${by} ${end} ${by}`}/>;
        })}
      </svg>
      {points.map(({row,col},i)=><button key={sources[i]} style={{left:col*62+4,top:row*44+4}}
        onClick={()=>focus(sources[i])} aria-label={t("查看第 {0} 张",sources[i]+1)}>{sources[i]+1}</button>)}
    </div>
  </div>;
}

export function Fragments({rows,update,organize,back,commit,busy}:Props){
  const [editing,edit]=useState<number>();
  const refs=useRef<(HTMLElement|null)[]>([]);
  const {proposal,incoming,sources,ready,blank,detached}=review(rows,organize);
  const patch=(i:number,part:Partial<Row>)=>update(rows.map((r,n)=>i===n?{...r,...part}:r));
  const all=(included:boolean)=>update(rows.map(row=>({...row,included})));
  function focus(i:number){
    refs.current[i]?.scrollIntoView({block:"center"});
    refs.current[i]?.focus({preventScroll:true});
  }
  return <div className="lc-fragments">
    <div className="lc-plan-summary">
      <p aria-live="polite">{t("已选 {0} / {1} 张卡片，{2} 条结构线",sources.length,rows.length,proposal.links.length)}</p>
      <div className="lc-buttons">
        <button disabled={busy||!ready} className="lc-primary" onClick={()=>commit(proposal)}>{t("确认放入画布")}</button>
        <button disabled={busy} onClick={back}>{t("修改材料")}</button>
      </div>
    </div>
    <Outline sources={sources} links={proposal.links} focus={focus}/>
    <div className="lc-plan-options">
      <button disabled={busy||sources.length===rows.length} onClick={()=>all(true)}>{t("全选")}</button>
      <button disabled={busy||!sources.length} onClick={()=>all(false)}>{t("全不选")}</button>
      <span>{t("可在「编辑」里调整连线")}</span>
    </div>
    {!sources.length&&<p role="status">{t("至少选择一张卡片。")}</p>}
    {!!blank.size&&<p role="alert">{t("请为第 {0} 张补充正文或取消选择。",[...blank].map(n=>n+1).join(t("、")))}</p>}
    {rows.map((row,i)=>{
      const isOpen=editing===i;
      const parents=sources.filter(source=>source<i);
      return <article className="lc-fragment" key={i} ref={node=>{refs.current[i]=node;}}
        tabIndex={-1} data-included={row.included} aria-label={t("第 {0} 张",i+1)}>
        <div className="lc-fragment-title">
          <input type="checkbox" checked={row.included} disabled={busy} aria-label={t("保留第 {0} 张",i+1)}
            onChange={e=>patch(i,{included:e.target.checked})}/>
          <h4>{i+1} · {row.title.trim()||t("无标题")}</h4>
          <button disabled={busy} aria-expanded={isOpen} onClick={()=>edit(isOpen?undefined:i)}>{isOpen?t("完成"):t("编辑")}</button>
        </div>
        {isOpen?<div className="lc-fragment-form">
          <label className="lc-field">{t("标题")}<input maxLength={120} disabled={busy} value={row.title} onChange={e=>patch(i,{title:e.target.value})}/></label>
          <label className="lc-field">{t("卡片正文")}<textarea value={row.content} rows={4} maxLength={20000} disabled={busy} onChange={e=>patch(i,{content:e.target.value})}/></label>
          {row.included&&!!parents.length&&<label className="lc-field">{t("上级卡片")}
            <select disabled={busy} value={row.parent??""} onChange={e=>patch(i,{parent:e.target.value===""?undefined:Number(e.target.value)})}>
              <option value="">{t("按当前方式连接")}</option>
              {detached.has(i)&&<option disabled value={row.parent}>{t("第 {0} 张已取消选择",row.parent!+1)}</option>}
              {parents.map(p=><option key={p} value={p}>{p+1} · {rows[p].title||t("无标题")}</option>)}
            </select>
          </label>}
        </div>:row.included&&<p className="lc-copy">{row.content}</p>}
        {row.included&&!!incoming[i].length&&<small>{t("连接自第 {0} 张",incoming[i].join(t("、")))}</small>}
        {detached.has(i)&&<p role="status">{t("上级卡片未选中，已按当前方式重新排列。")}</p>}
      </article>;
    })}
  </div>;
}
