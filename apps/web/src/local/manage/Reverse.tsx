import {useEffect,useRef,useState} from "react";
import {FileInput} from "lucide-react";
import {reverseRagTypes} from "@co-growth/contracts/graph";
import {intlLocale,t} from "../../i18n";
import {typeNames} from "../cardBrowse";
import {readMaterial} from "../readMaterial";
import {failure} from "../repository";
import {Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit} from "./service";

type Kind=typeof reverseRagTypes[number];
type Chunk={index:number;receipt:string;text:string;content?:string;card_type:Kind;title:string;summary:string;tags:string[];
  reason:string;ai_classified:boolean;scores:{card_type:Kind;similarity:number}[]};
type Analysis={chunks:Chunk[];warning:string;total_chunks:number;analyzed_chunks:number;ai_classified_count:number;file_name:string};
type Log={feedback_id:string;created_at:string;original_type:Kind;final_type:Kind;final:{title:string}};
type Models={models:{id:string;label:string}[]};

function LogBook({close}:{close:()=>void}){
  const log=useRemote<{feedback:Log[]}>("chunkHistory");
  return <>
    <button onClick={close}>{t("返回分析")}</button><Status {...log}/>
    {log.data&&!log.data.feedback.length&&<p>{t("还没有提交记录。")}</p>}
    {log.data?.feedback.map(row=><div className="mg-entry" key={row.feedback_id}>
      <b>{row.final.title}</b><small>{new Date(row.created_at).toLocaleString(intlLocale())} · {t(typeNames[row.original_type])} → {t(typeNames[row.final_type])}</small>
    </div>)}
  </>;
}
function Results({data,back}:{data:Analysis;back:()=>void}){
  const m=useManager(),submit=useSubmit();
  const [chunks,set]=useState(data.chunks),[current,choose]=useState(0),[saved,keep]=useState<Record<number,string>>({});
  const row=chunks[current],disabled=submit.busy||!!saved[current];
  const change=(patch:Partial<Chunk>)=>{
    submit.clear();set(old=>old.map((item,i)=>i===current?{...item,...patch}:item));
  };
  const invalid=!row?.title.trim()||!(row?.content??row?.text??"").trim()||
    row?.tags.filter(s=>!!s.trim()).length>100||row?.tags.some(s=>s.trim().length>80);
  return <>
    <div className="mg-between">
      <h3>{data.file_name}</h3><button disabled={submit.busy} onClick={back}>{t("返回原文")}</button>
    </div>
    <p>{t("已分析 {0} / {1} 段，模型分类 {2} 段。",data.analyzed_chunks,data.total_chunks,data.ai_classified_count)}</p>
    {data.warning&&<p className="mg-note">{t("部分内容使用算法分类建议。请核对每段标题和类型。")}</p>}
    {!row?<p>{t("没有找到可保存的片段。")}</p>:<>
      <label>{t("选择片段")}<select disabled={submit.busy} value={current} onChange={e=>{choose(Number(e.target.value));submit.clear();}}>
        {chunks.map((item,i)=><option key={item.index} value={i}>{saved[i]?"✓ ":""}{i+1}. {item.title}</option>)}
      </select></label>
      <div className="mg-grid">
        <label>{t("卡片类型")}<select disabled={disabled} value={row.card_type} onChange={e=>change({card_type:e.target.value as Kind})}>
          {reverseRagTypes.map(kind=><option key={kind} value={kind}>{t(typeNames[kind])}</option>)}</select></label>
        <label>{t("标题")}<input disabled={disabled} maxLength={240} value={row.title} onChange={e=>change({title:e.target.value})}/></label>
      </div>
      {row.reason&&<p className="mg-note">{row.reason}</p>}
      <label>{t("正文")}<textarea rows={6} disabled={disabled} value={row.content??row.text} maxLength={100000}
        onChange={e=>change({content:e.target.value})}/></label>
      <label>{t("摘要")}<textarea disabled={disabled} value={row.summary} maxLength={12000} onChange={e=>change({summary:e.target.value})}/></label>
      <label>{t("标签，用逗号分隔")}<input disabled={disabled} value={row.tags.join(",")} onChange={e=>change({tags:e.target.value.split(/[,，]/)})}/></label>
      <p className="mg-note">{t("保存当前片段时，账号会记录原分类和修改后的内容。其他片段不会自动入库。")}</p>
      <div className="mg-sticky mg-between">
        <Status {...submit}/>
        <div className="mg-row">
          <button disabled={submit.busy||!current} onClick={()=>{choose(current-1);submit.clear();}}>{t("上一段")}</button>
          <button disabled={submit.busy||current===chunks.length-1} onClick={()=>{choose(current+1);submit.clear();}}>{t("下一段")}</button>
          <button disabled={disabled||invalid} className="mg-primary" onClick={()=>submit.run(async call=>{
            const final={card_type:row.card_type,title:row.title.trim(),summary:row.summary.trim(),
              content:(row.content??row.text).trim(),tags:row.tags.map(v=>v.trim()).filter(Boolean)};
            const result=await call<{card_id:string;already_submitted:boolean}>({action:"saveChunk",body:{receipt:row.receipt,final},confirmed:true});
            if(!result.card_id)throw Error(t("请核对提交记录。"));
            keep(old=>({...old,[current]:result.card_id}));m.refresh();void m.account.sync("download");
            return t(result.already_submitted?"这个片段已经入库，没有重复创建。":"已保存到个人空间");
          })}>{t(saved[current]?"已保存":"保存当前片段")}</button>
        </div>
      </div>
    </>}
  </>;
}
export default function Reverse(){
  const models=useRemote<Models>("models"),submit=useSubmit();
  const [name,rename]=useState(""),[text,set]=useState(""),[model,select]=useState(""),[error,warn]=useState("");
  const [reading,wait]=useState(false),[agree,check]=useState(false),[log,list]=useState(false);
  const [result,show]=useState<Analysis>();
  const task=useRef<AbortController|null>(null);
  const file=useRef<HTMLInputElement>(null);
  const locked=reading||submit.busy;
  useEffect(()=>()=>task.current?.abort(),[]);
  useDraft(!!text.trim());
  async function load(input?:File){
    if(!input||locked)return;
    if(text.trim()&&!confirm(t("用新文件覆盖当前输入？")))return;
    const abort=task.current=new AbortController();
    wait(true);warn("");check(false);submit.clear();
    try{
      const value=(await readMaterial(input,abort.signal)).trim();
      abort.signal.throwIfAborted();
      if(!value||value.length>400000)throw Error(t("需要 1 至 40 万字的文本。请检查文件或分段尝试。"));
      set(value);rename(input.name.slice(0,240));
    }catch(e){if(!abort.signal.aborted)warn(failure(e));}
    finally{if(!abort.signal.aborted)wait(false);}
  }
  if(log)return <LogBook close={()=>list(false)}/>;
  if(result)return <Results data={result} back={()=>{if(confirm(t("返回原文会放弃未保存的片段修改。继续吗？"))){show(undefined);check(false);}}}/>;
  return <>
    <div className="mg-between">
      <input ref={file} type="file" hidden accept=".pdf,.docx,.txt,.md,.markdown,.json,.csv,.jsonl,.yaml,.yml,.xml,.html,.js,.ts,.py,.rs,.log"
        onChange={e=>{void load(e.target.files?.[0]);e.target.value="";}}/>
      <button disabled={locked} onClick={()=>file.current?.click()}><FileInput size={16}/>{t("选取文件")}</button>
      <button disabled={locked} onClick={()=>list(true)}>{t("提交记录")}</button>
    </div>
    {reading&&<p role="status">{t("正在本机提取文字…")}</p>}
    {name&&<label>{t("一并发送的文件名")}<input value={name} maxLength={240} disabled={locked} onChange={e=>{rename(e.target.value);check(false);}}/></label>}
    <label>{t("核对要发送的文字")}<textarea rows={9} value={text} maxLength={400000} disabled={locked}
      placeholder={t("粘贴文字，或从 PDF、DOCX、纯文本文件中提取。")} onChange={e=>{set(e.target.value);check(false);warn("");}}/></label>
    <small>{text.length.toLocaleString(intlLocale())} / 400,000</small>
    <label>{t("分类模型")}<select value={model} disabled={locked} onChange={e=>{select(e.target.value);check(false);}}>
      <option value="">{t("账号默认模型")}</option>
      {models.data?.models.map(v=><option value={v.id} key={v.id}>{v.label}</option>)}
    </select></label>
    <Status {...models}/>
    <label className="mg-check"><input type="checkbox" checked={agree} disabled={locked} onChange={e=>check(e.target.checked)}/>
      {t("同意将以上文件名和文字发送到平台和所选模型进行分类，可能消耗额度。原文件不会上传。")}</label>
    <Status error={error}/><Status {...submit}/>
    <div className="mg-row mg-end">
      <button className="mg-primary" disabled={!agree||locked||!text.trim()} onClick={()=>submit.run(async call=>{
        const data=await call<Analysis>({action:"analyze",confirmed:true,
          body:{file_name:name.trim()||t("直接输入的文本"),input_kind:name.trim()?"file":"text",text,model_selected:model||undefined}});
        show(data);
      })}>{t("开始分析")}</button>
    </div>
  </>;
}
