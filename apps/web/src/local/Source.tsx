import {useEffect,useRef,useState} from "react";
import {FileText} from "lucide-react";
import {t} from "../i18n";
import {readFile} from "./readFile";
import {failure} from "./repository";
import "./source.css";

const limit=1048576;
type Loaded={name:string;size:number;pages:number;empty:number};
type Incoming=Loaded&{text:string};

export function Source({file,value,update,reading,onReading}:{
  file:boolean;value:string;update:(v:string)=>void;reading:boolean;onReading:(value:boolean)=>void
}){
  const picker=useRef<HTMLInputElement>(null);
  const controller=useRef<AbortController|null>(null);
  const [error,say]=useState("");
  const [pending,review]=useState<Incoming>();
  const [loaded,describe]=useState<Loaded>();
  const [progress,show]=useState("");
  useEffect(()=>()=>controller.current?.abort(),[]);
  function cancel(){
    controller.current?.abort();
    controller.current=null;
    review(undefined);onReading(false);say("");
  }
  function take({text,...summary}:Incoming,append:boolean){
    const next=append?value+"\n\n"+text:text;
    if(next.length>limit){say(t("合并后的材料太长，请先缩短原文。"));return;}
    update(next);describe(summary);cancel();
  }
  async function load(input:File){
    const run=new AbortController();
    controller.current?.abort();controller.current=run;
    onReading(true);say("");show(t("正在本机读取…"));
    let pages=0,empty=0;
    try{
      const text=await readFile(input,run.signal,(page,total,blank)=>{
        pages=total;
        if(blank)empty++;
        show(t("正在读取第 {0} 页，共 {1} 页",String(page),String(total)));
      });
      if(run.signal.aborted)return;
      const next={name:input.name,size:text.length,pages,empty,text};
      if(value.length)review(next);
      else take(next,false);
    }catch(e){
      if(run.signal.aborted)return;
      say(t(failure(e)));onReading(false);controller.current=null;
    }
  }
  function summary(source:Loaded){
    return <>
      <strong>{source.name}</strong>
      <span>{source.pages?t("共 {0} 页，提取 {1} 个字符",String(source.pages),String(source.size)):t("已读取 {0} 个字符",String(source.size))}</span>
      {source.empty>0&&<span>{t("其中 {0} 页没有可提取的文字，已跳过。",String(source.empty))}</span>}
    </>;
  }
  return <>
    {file&&<section className="lc-document-source" aria-label={t("本机文档")}>
      <input ref={picker} type="file" hidden disabled={reading} accept=".pdf,.docx,.txt,.md,.markdown" onChange={e=>{
        const selected=e.target.files?.[0];e.target.value="";
        if(selected)void load(selected);
      }}/>
      {!reading&&<><button type="button" onClick={()=>picker.current?.click()}><FileText size={17}/>{t("从本机读取文档")}</button>
        <small>{t("PDF、DOCX 最高 20 MB，TXT、Markdown 最高 1 MB。只在本机提取文字。")}</small>
        {loaded&&<div role="status">{summary(loaded)}</div>}</>}
      {pending?<div className="lc-import-choice">
        <div role="status">{summary(pending)}</div>
        <p>{t("原始材料已有内容。追加或替换后，需重新预览卡片。")}</p>
        <details><summary>{t("查看新文件内容")}</summary><pre>{pending.text.slice(0,1200)}{pending.size>1200?"…":""}</pre></details>
        <div className="lc-buttons">
          <button className="lc-primary" onClick={()=>take(pending,true)}>{t("追加到末尾")}</button>
          <button onClick={()=>take(pending,false)}>{t("替换原文")}</button>
          <button onClick={cancel}>{t("取消")}</button>
        </div>
      </div>:reading&&<div className="lc-row"><span role="status">{progress}</span>
        <button onClick={cancel}>{t("取消读取")}</button></div>}
      {error&&<p role="alert">{error}</p>}
    </section>}
    <label className="lc-field">{t("原始材料")}<textarea disabled={reading} rows={8} value={value} maxLength={limit}
      onChange={e=>{say("");describe(undefined);update(e.target.value);}} placeholder={t("粘贴文章或对话")}/></label>
  </>;
}
