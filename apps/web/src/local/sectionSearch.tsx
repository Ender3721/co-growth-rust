import {useMemo,useState} from "react";
import {t} from "../i18n";
import type {Piece} from "./draft";
import type {Batch} from "./batches";
import "./sectionSearch.css";

type Props={
  text:string;split:(text:string)=>Piece[];value:Batch;
  update:(next:Batch)=>void;disabled:boolean;max:number;
  range?:{first:number;last:number};
};

function snippet(text:string,at=0,width=0){
  const begin=Math.max(0,at-24),end=Math.min(text.length,Math.max(76,at+width+28));
  const head=begin>0&&/[\uDC00-\uDFFF]/.test(text[begin])?begin-1:begin;
  const tail=end<text.length&&/[\uDC00-\uDFFF]/.test(text[end])?end+1:end;
  return (head?"…":"")+text.slice(head,tail).replace(/\s+/g," ")+(tail<text.length?"…":"");
}

// Section numbers always come from the active splitter, including speaker turns.
// Search stays in this mounted control and never enters the saved material.
export function SectionSearch({text,split,value,update,disabled,max,range}:Props){
  const [query,type]=useState("");
  const [position,move]=useState(0);
  const rows=useMemo(()=>split(text),[text,split]);
  const term=query.trim().toLowerCase();
  const hits=useMemo(()=>{
    const list:number[]=[];
    if(term)rows.forEach(({title,content},n)=>{
      if(content.toLowerCase().includes(term)||title.toLowerCase().includes(term))list.push(n);
    });
    return list;
  },[rows,term]);
  const index=position<hits.length?position:0;
  const current=hits[index],number=current+1;
  const row=rows[current];
  const match=row?.content.toLowerCase().indexOf(term)??-1;
  function pick(side:"first"|"last"|"only"){
    const first=side==="last"&&range&&range.first<=number&&number-range.first<max?range.first:number;
    const last=side==="first"&&range&&range.last>=number&&range.last-number<max?range.last:number;
    update({...value,first:String(first),last:String(last)});
  }
  function boundary(n:number){
    const part=rows[n-1];
    if(!part)return null;
    return <p key={n}><b>{t("第 {0} 段",n)}</b> {snippet(part.content)}</p>;
  }
  return <fieldset className="lc-lookup" disabled={disabled}>
    {range&&<section className="lc-limits">
      {boundary(range.first)}{range.last!==range.first&&boundary(range.last)}
    </section>}
    <label>{t("在材料中查找")}
      <input type="search" autoComplete="off" spellCheck={false} maxLength={120}
        value={query} placeholder={t("输入正文或发言人")} onChange={e=>{type(e.target.value);move(0);}}/>
    </label>
    {!!term&&<section>
      <div aria-live="polite">
        {!row?<span>{t("没有找到相符的段落。请换个词试试。")}</span>:<>
          <strong>{t("第 {0} 段 · 匹配 {1} / {2}",number,index+1,hits.length)}</strong>
          <p>{match<0&&<b>{row.title} </b>}{snippet(row.content,Math.max(0,match),term.length)}</p>
        </>}
      </div>
      {row&&<>
        <nav aria-label={t("查找结果")}>
          <button type="button" disabled={!index} onClick={()=>move(index-1)}>{t("上一处")}</button>
          <button type="button" disabled={index+1>=hits.length} onClick={()=>move(index+1)}>{t("下一处")}</button>
        </nav>
        <nav aria-label={t("用查找结果选范围")}>
          <button type="button" onClick={()=>pick("first")}>{t("从这段开始")}</button>
          <button type="button" onClick={()=>pick("last")}>{t("到这段结束")}</button>
          <button type="button" onClick={()=>pick("only")}>{t("只选这段")}</button>
        </nav>
        <small>{t("若起止顺序相反或超过 200 段，只选当前段。")}</small>
      </>}
    </section>}
  </fieldset>;
}
