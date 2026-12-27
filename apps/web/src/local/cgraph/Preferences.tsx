import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Languages,SaveAll,X} from "lucide-react";
import {getUiLanguage,setUiLanguage,t,useUiLanguage,useUiLanguagePreference,type UiLanguagePreference} from "../../i18n";
import {versionLine,type GraphFormat,type Syntax} from "./syntax";

type DefaultSyntax=Syntax|"auto";
const key="cg.cgraph-new-syntax";
let fallback:DefaultSyntax|undefined;
function preference():DefaultSyntax{
  if(fallback)return fallback;
  try{
    const value=localStorage.getItem(key);
    return value==="zh"||value==="en"?value:"auto";
  }catch{return "auto";}
}
export function newFileSyntax():Syntax{
  const choice=preference();
  return choice==="auto"?(getUiLanguage()==="en"?"en":"zh"):choice;
}
const languageName=(syntax:Syntax)=>syntax==="en"?"English":t("中文");
function SyntaxOptions({classic=false}:{classic?:boolean}){
  return <>
    <option value="en" lang="en">English</option>
    <option value="zh">{classic?t("中文（兼容 0.3.7 和 0.3.8）"):t("中文")}</option>
  </>;
}
export type CopyOptions={syntax:Syntax;format:GraphFormat};
type Props={
  source?:Syntax;format?:GraphFormat;disabled?:boolean;className?:string;
  onOpenChange?:(open:boolean)=>void;saveAs?:(options:CopyOptions)=>void;
};
export function LanguageButton({source,format,disabled,className,onOpenChange,saveAs}:Props){
  const [open,setOpen]=useState(false);
  const title=source?t("语言设置 · 当前文件语法为{0}",languageName(source)):t("语言设置");
  function change(value:boolean){setOpen(value);onOpenChange?.(value);}
  return <>
    <button type="button" className={className} title={title} aria-label={t("语言设置")} aria-haspopup="dialog"
      disabled={disabled} onClick={()=>change(true)}>
      <Languages size={16}/>{source?<small className="cg-syntax">{source==="en"?"EN":"中文"}</small>:t("语言设置")}
    </button>
    {open&&createPortal(<Preferences source={source} format={format} close={()=>change(false)} saveAs={saveAs}/>,document.body)}
  </>;
}
export function SaveCopy({source,format,disabled,onOpenChange,saveAs}:Required<Pick<Props,"source"|"format"|"disabled"|"onOpenChange"|"saveAs">>){
  const [open,setOpen]=useState(false);
  function change(value:boolean){setOpen(value);onOpenChange(value);}
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled} title={t("另存为 .cgraph 或 .cgraphx")} onClick={()=>change(true)}>
      <SaveAll size={16}/>{t("另存为")}
    </button>
    {open&&createPortal(<Preferences copyOnly source={source} format={format} close={()=>change(false)} saveAs={saveAs}/>,document.body)}
  </>;
}
function Preferences({source,format="cgraph",close,saveAs,copyOnly}:Pick<Props,"source"|"format"|"saveAs">&{close:()=>void;copyOnly?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  const language=useUiLanguage(),ui=useUiLanguagePreference();
  const [initial,setInitial]=useState(preference);
  const [copy,setCopy]=useState<Syntax|"keep">("keep");
  const [target,setTarget]=useState(format);
  const title=copyOnly?t("另存为"):t("语言设置");
  useEffect(()=>{const dlg=ref.current!;dlg.showModal();return ()=>dlg.close();},[]);
  function remember(value:DefaultSyntax){
    setInitial(value);
    try{localStorage.setItem(key,value);fallback=undefined;}catch{fallback=value;}
  }
  return <dialog ref={ref} className="cg-file-prompt cg-languages" aria-label={title}
    onCancel={event=>{event.preventDefault();close();}} onKeyDown={event=>event.stopPropagation()}>
    <header>{title}<button aria-label={t("关闭面板")} onClick={close}><X size={17}/></button></header>
    {!copyOnly&&<>
    <label>{t("界面语言")}
      <select aria-label={t("界面语言")} value={ui} onChange={e=>setUiLanguage(e.target.value as UiLanguagePreference)}>
        <option value="auto">{t("自动")}</option>
        <option value="zh-CN" lang="zh-CN">中文</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
    <label>{t("新建和导出的文件语法")}
      <select aria-label={t("新建和导出的文件语法")} value={initial} onChange={e=>remember(e.target.value as DefaultSyntax)}>
        <option value="auto">{t("跟随界面（{0}）",languageName(language==="en"?"en":"zh"))}</option>
        <SyntaxOptions/>
      </select>
    </label>
    <p>{t("语法只影响文件中的字段名和标记，不会翻译你的内容。")}</p>
    </>}
    {source&&<section>
      {copyOnly?<strong>{t("当前格式为 .{0}",format)}</strong>:<>
        <strong>{t("当前文件语法为{0}",languageName(source))}</strong>
        <code>{versionLine(format,source)}</code>
        <p>{t("保存时沿用原语法。要更换语法，请另存一份。")}</p>
      </>}
      {copyOnly&&<label>{t("副本格式")}
        <select aria-label={t("副本格式")} value={target} onChange={e=>setTarget(e.target.value as GraphFormat)}>
          <option value="cgraphx">{t(".cgraphx · 每条关系和说明写在一起")}</option>
          <option value="cgraph">{t(".cgraph · 兼容 CGraph 5")}</option>
        </select>
      </label>}
      <label>{t("副本语法")}
        <select aria-label={t("副本语法")} value={copy} onChange={e=>setCopy(e.target.value as Syntax|"keep")}>
          <option value="keep">{t("保留原语法（{0}）",languageName(source))}</option>
          <SyntaxOptions classic={target==="cgraph"}/>
        </select>
      </label>
      {copyOnly&&<p>{t("每条关系的方向、名称和说明都会保留。另存后继续编辑副本，原文件不变。")}</p>}
    </section>}
    <footer><button onClick={close} className={source?"":"cg-primary"}>{copyOnly?t("取消"):t("完成")}</button>
      {saveAs&&source&&<button className="cg-primary" onClick={()=>{close();saveAs({syntax:copy==="keep"?source:copy,format:target});}}>{t("另存为…")}</button>}
    </footer>
  </dialog>;
}
