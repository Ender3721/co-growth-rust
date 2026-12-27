import {useEffect,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,Blocks,BriefcaseBusiness,ExternalLink,FileSearch,FileText,HardDrive,Layers,ListOrdered,MessageSquareText,Palette,Pencil,Radar} from "lucide-react";
import {unzipSync} from "fflate";
import {SkinView} from "../SkinView";
import {t,useUiLanguage} from "../i18n";
import {buildTextPointCanvas,splitTextPoints,type TextPointMode,TEXT_POINT_INPUT_LIMIT} from "../textPoints";
import type {CanvasDraft} from "../types";
import {turns} from "./turns";
import {failure} from "./repository";
import "./more-tools.css";

const names={points:"文本分点",chats:"玩转聊天记录",documents:"文档解",diary:"写日记",experience:"写经验",skin:"客户端皮肤"};
type Tool=keyof typeof names;
type Props={enabled:(id:string)=>boolean;offline:boolean;hideOffline:boolean;busy:boolean;space:string;
  build:()=>void;openFiles:()=>void;create:(draft:CanvasDraft)=>void;note:(title:string,content:string)=>void;children:ReactNode};

async function readMaterial(file:File,signal:AbortSignal){
  if(!file.size||file.size>20*1024*1024)throw Error("请选择 20 MB 以内、含有文字的文件。");
  if(/\.pdf$/i.test(file.name))return (await import("../readPdf")).readPdf(file,signal,key=>key);
  if(/\.docx$/i.test(file.name)){
    const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>entry.name==="word/document.xml"&&entry.originalSize<=8*1024*1024});
    const body=entries["word/document.xml"];
    if(!body||body.byteLength>8*1024*1024)throw Error("无法读取 DOCX 正文，或正文过大。");
    const xml=new TextDecoder().decode(body);
    if(/<!DOCTYPE/i.test(xml))throw Error("不支持此文档格式。");
    const doc=new DOMParser().parseFromString(xml,"application/xml");
    return Array.from(doc.getElementsByTagNameNS("*","p"),p=>Array.from(p.getElementsByTagNameNS("*","t"),t=>t.textContent).join("")).join("\n\n");
  }
  if(!/\.(txt|md|markdown|json)$/i.test(file.name))throw Error("请选择 PDF、DOCX、TXT、Markdown 或 JSON 文件。");
  return new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
}

export function MoreTools(props:Props){
  useUiLanguage();
  const {enabled,offline,busy,children,space}=props;
  const [tool,choose]=useState<Tool>();
  const [source,write]=useState(""),[title,rename]=useState("");
  const [mode,split]=useState<TextPointMode>("auto"),[points,preview]=useState<string[]>();
  const [error,report]=useState(""),[reading,wait]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const blocked=busy||reading;
  function select(next?:Tool){
    controller.current?.abort();wait(false);preview(undefined);report("");write("");
    rename(next==="diary"?new Date().toLocaleDateString("zh-CN")+" 日记":"");
    split(next==="documents"?"paragraphs":"auto");choose(next);
  }
  function option(id:Tool,icon:ReactNode,detail:string){
    return <button aria-label={names[id]} onClick={()=>select(id)}>{icon}{names[id]}<small>{detail}</small></button>;
  }
  function online(path:string,icon:ReactNode,label:string,detail:string){
    if(offline&&props.hideOffline)return null;
    return <a href={offline?undefined:"https://co-growth.cn/#"+path} aria-label={label} aria-disabled={offline}
      rel="noreferrer noopener" target="_blank">{icon}<span>{label} <em>{offline?"离线":"网页版"} <ExternalLink size={12}/></em></span><small>{detail}</small></a>;
  }
  async function load(file:File){
    const abort=new AbortController();
    controller.current=abort;wait(true);report("");
    try{
      const value=(await readMaterial(file,abort.signal)).trim();
      if(abort.signal.aborted)return;
      if(!value)throw Error("文件中没有可提取的文字。");
      if(value.length>TEXT_POINT_INPUT_LIMIT)throw Error("文字超过 20 万字，请分段导入。");
      write(value);rename(file.name.replace(/\.[^.]+$/,""));preview(undefined);
    }catch(e){if(!abort.signal.aborted)report(failure(e));}
    finally{if(!abort.signal.aborted)wait(false);}
  }
  if(!tool)return <div className="lc-options">
    {children}
    {enabled("canvas.library")&&enabled("canvas.workspace")&&<>
      {option("points",<ListOrdered/>,"按序号、换行或标题拆分，一点一卡")}
      {option("chats",<MessageSquareText/>,"按发言人拆成卡片，保留对话顺序")}
      {option("documents",<FileText/>,"在本机读取 PDF、DOCX 和文本")}
    </>}
    {enabled("card.content")&&<>
      {option("diary",<Pencil/>,"将今天的记录保存为一张卡片")}
      {option("experience",<BriefcaseBusiness/>,"记录做法、结果和下次要改进的事")}
    </>}
    {online("file-reverse-rag",<FileSearch/>,"文件逆 RAG","按内容分类并提交到卡片库")}
    {online("information",<Layers/>,"玩信息","查看分类和提问时调用的资料")}
    {online("model-reviews",<Radar/>,"模型评价广场","查看公开评分，评价用过的模型")}
    <button aria-label="自定义模块" onClick={props.build}><Blocks/>自定义模块<small>进入构建空间，调整功能和接线</small></button>
    {enabled("ui.custom")&&option("skin",<Palette/>,"预览并保存配色、字体和圆角")}
    {enabled("file.cgraph")&&<button aria-label={t("打开图文档")} onClick={props.openFiles}><HardDrive/>{t("打开图文档")}<small>{t("在本地空间打开 .cgraph 或 .cgraphx 文件")}</small></button>}
  </div>;
  const notes=tool==="diary"||tool==="experience",chat=tool==="chats";
  function parse(){
    report("");
    const next=chat?turns(source).map(t=>t.title+"："+t.content):splitTextPoints(source,mode);
    if(next.length===0||next.length>1000||next.some(p=>p.length>100000)){report("请将材料分成 1 至 1000 张卡片，每张不超过 10 万字。");return;}
    preview(next);
  }
  return <section className="lc-subtool">
    <div className="lc-row"><button disabled={blocked} onClick={()=>select()}><ArrowLeft size={16}/>所有功能</button><h3>{names[tool]}</h3></div>
    {tool==="skin"?<SkinView embedded onBack={()=>select()}/>:<>
      <p>{notes?"保存到":"确认后新建画布到"}「{space}」</p>
      <label className="lc-field">标题<input value={title} maxLength={120} placeholder={names[tool]} disabled={blocked} onChange={e=>rename(e.target.value)}/></label>
      {points?<><p>共 {points.length} 张卡片</p>
        <div className="lc-buttons"><button disabled={blocked} onClick={()=>preview(undefined)}>修改材料</button>
          <button className="lc-primary" disabled={blocked} onClick={()=>{try{props.create(buildTextPointCanvas(title.trim()||names[tool],points,undefined,mode));}catch(e){report(failure(e));}}}>新建画布</button></div>
        <ol>{points.map((p,i)=><li key={i}>{p}</li>)}</ol>
      </>:<>
        {!notes&&<label className="lc-field">读取本机文件<input type="file" accept=".pdf,.docx,.txt,.md,.markdown,.json" disabled={blocked} onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
        }}/></label>}
        {!notes&&!chat&&<label className="lc-field">分点方式<select value={mode} disabled={blocked} onChange={e=>split(e.target.value as TextPointMode)}>
          <option value="auto">自动识别序号</option><option value="lines">按行</option><option value="paragraphs">按空行</option><option value="markdown">按 Markdown 标题</option>
        </select></label>}
        <label className="lc-field">{notes?"正文":"原文"}<textarea value={source} rows={10} disabled={blocked} maxLength={notes?100000:TEXT_POINT_INPUT_LIMIT}
          placeholder={chat?"每轮用「发言人：内容」开头":tool==="experience"?"发生了什么？你怎么做？结果如何？下次怎么改？":notes?"写下今天想记住的事":"输入或粘贴文本"}
          onChange={e=>write(e.target.value)}/></label>
        <button className="lc-primary" disabled={!source.trim()||blocked} onClick={()=>notes?props.note(title.trim()||names[tool],source):parse()}>{reading?"正在读取…":notes?"保存卡片":"预览卡片"}</button>
      </>}
      {error&&<p role="alert">{error}</p>}
    </>}
  </section>;
}
