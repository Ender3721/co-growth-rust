import {useEffect,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,Blocks,BriefcaseBusiness,ExternalLink,FileSearch,FileText,HardDrive,ListOrdered,MessageSquareText,Palette,Pencil,Radar} from "lucide-react";
import {UniverseLink} from "./UniverseLink";
import {documentText} from "./documentText";
import {SkinView} from "../SkinView";
import {saveDeviceSkin} from "./deviceSkin";
import {intlLocale,t,useUiLanguage} from "../i18n";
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
  if(/\.(pdf|docx)$/i.test(file.name))return documentText(file,signal);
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
    rename(next==="diary"?t("{0} 日记",new Date().toLocaleDateString(intlLocale())):"");
    split(next==="documents"?"paragraphs":"auto");choose(next);
  }
  function option(id:Tool,icon:ReactNode,detail:string){
    const name=t(names[id]);
    return <button aria-label={name} onClick={()=>select(id)}>{icon}{name}<small>{t(detail)}</small></button>;
  }
  function online(path:string,icon:ReactNode,label:string,detail:string){
    if(offline&&props.hideOffline)return null;
    return <a href={offline?undefined:"https://co-growth.cn/#"+path} aria-label={t(label)} aria-disabled={offline}
      rel="noreferrer noopener" target="_blank">{icon}<span>{t(label)} <em>{offline?t("离线"):t("在云端空间打开")} <ExternalLink size={12}/></em></span><small>{t(detail)}</small></a>;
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
    <UniverseLink offline={offline} hideOffline={props.hideOffline}/>
    {online("model-reviews",<Radar/>,"模型评价广场","查看公开评分，评价用过的模型")}
    <button aria-label={t("自定义模块")} onClick={props.build}><Blocks/>{t("自定义模块")}<small>{t("进入构建空间，调整功能和接线")}</small></button>
    {enabled("ui.custom")&&option("skin",<Palette/>,"预览并保存配色、字体和圆角")}
    {enabled("file.cgraph")&&<button aria-label={t("打开图文档")} onClick={props.openFiles}><HardDrive/>{t("打开图文档")}<small>{t("在本地空间打开 .cgraph 或 .cgraphx 文件")}</small></button>}
  </div>;
  const notes=tool==="diary"||tool==="experience",chat=tool==="chats",name=t(names[tool]);
  function parse(){
    report("");
    const next=chat?turns(source,t("对话背景")).map(turn=>t("{0}：{1}",turn.title,turn.content)):splitTextPoints(source,mode);
    if(next.length===0||next.length>1000||next.some(p=>p.length>100000)){report("请将材料分成 1 至 1000 张卡片，每张不超过 10 万字。");return;}
    preview(next);
  }
  return <section className="lc-subtool">
    <div className="lc-row"><button disabled={blocked} onClick={()=>select()}><ArrowLeft size={16}/>{t("所有功能")}</button><h3>{name}</h3></div>
    {tool==="skin"?<SkinView embedded persist={saveDeviceSkin} onBack={()=>select()}/>:<>
      <p>{notes?t("保存到「{0}」",space):t("确认后新建画布到「{0}」",space)}</p>
      <label className="lc-field">{t("标题")}<input value={title} maxLength={120} placeholder={name} disabled={blocked} onChange={e=>rename(e.target.value)}/></label>
      {points?<><p>{points.length===1?t("共 1 张卡片"):t("共 {0} 张卡片",points.length)}</p>
        <div className="lc-buttons"><button disabled={blocked} onClick={()=>preview(undefined)}>{t("修改材料")}</button>
          <button className="lc-primary" disabled={blocked} onClick={()=>{try{props.create(buildTextPointCanvas(title.trim()||name,points,undefined,mode));}catch(e){report(failure(e));}}}>{t("新建画布")}</button></div>
        <ol>{points.map((p,i)=><li key={i}>{p}</li>)}</ol>
      </>:<>
        {!notes&&<label className="lc-field">{t("读取本机文件")}<input type="file" accept=".pdf,.docx,.txt,.md,.markdown,.json" disabled={blocked} onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
        }}/></label>}
        {!notes&&!chat&&<label className="lc-field">{t("分点方式")}<select value={mode} disabled={blocked} onChange={e=>split(e.target.value as TextPointMode)}>
          <option value="auto">{t("自动识别序号")}</option><option value="lines">{t("按行")}</option><option value="paragraphs">{t("按空行")}</option><option value="markdown">{t("按 Markdown 标题")}</option>
        </select></label>}
        <label className="lc-field">{notes?t("正文"):t("原文")}<textarea value={source} rows={10} disabled={blocked} maxLength={notes?100000:TEXT_POINT_INPUT_LIMIT}
          placeholder={chat?t("每轮用「发言人：内容」开头"):tool==="experience"?t("发生了什么？你怎么做？结果如何？下次怎么改？"):notes?t("写下今天想记住的事"):t("输入或粘贴文本")}
          onChange={e=>write(e.target.value)}/></label>
        <button className="lc-primary" disabled={!source.trim()||blocked} onClick={()=>notes?props.note(title.trim()||name,source):parse()}>{reading?t("正在读取…"):notes?t("保存卡片"):t("预览卡片")}</button>
      </>}
      {error&&<p role="alert">{t(error)}</p>}
    </>}
  </section>;
}
