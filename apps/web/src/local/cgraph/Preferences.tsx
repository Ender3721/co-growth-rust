import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Languages,X} from "lucide-react";
import {getUiLanguage,setUiLanguage,t,useUiLanguage,useUiLanguagePreference,type UiLanguagePreference} from "../../i18n";
import {EN_VERSION,VERSION,type Syntax} from "./format";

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
function SyntaxOptions(){
  return <>
    <option value="en" lang="en">English</option>
    <option value="zh">{t("中文（兼容 0.3.7 和 0.3.8）")}</option>
  </>;
}
type Props={
  source?:Syntax;disabled?:boolean;className?:string;
  onOpenChange?:(open:boolean)=>void;saveAs?:(syntax?:Syntax)=>void;
};
export function LanguageButton({source,disabled,className,onOpenChange,saveAs}:Props){
  const [open,setOpen]=useState(false);
  const title=source?t("语言设置 · 当前文件语法为{0}",languageName(source)):t("语言设置");
  function change(value:boolean){setOpen(value);onOpenChange?.(value);}
  return <>
    <button type="button" className={className} title={title} aria-label={t("语言设置")} aria-haspopup="dialog"
      disabled={disabled} onClick={()=>change(true)}>
      <Languages size={16}/>{source?<small className="cg-syntax">{source==="en"?"EN":"中文"}</small>:t("语言设置")}
    </button>
    {open&&createPortal(<Preferences source={source} close={()=>change(false)} saveAs={saveAs}/>,document.body)}
  </>;
}
function Preferences({source,close,saveAs}:Pick<Props,"source"|"saveAs">&{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const language=useUiLanguage(),ui=useUiLanguagePreference();
  const [initial,setInitial]=useState(preference);
  const [copy,setCopy]=useState<Syntax|"keep">("keep");
  useEffect(()=>{const dlg=ref.current!;dlg.showModal();return ()=>dlg.close();},[]);
  function remember(value:DefaultSyntax){
    setInitial(value);
    try{localStorage.setItem(key,value);fallback=undefined;}catch{fallback=value;}
  }
  return <dialog ref={ref} className="cg-file-prompt cg-languages" aria-label={t("语言设置")}
    onCancel={event=>{event.preventDefault();close();}} onKeyDown={event=>event.stopPropagation()}>
    <header>{t("语言设置")}<button aria-label={t("关闭面板")} onClick={close}><X size={17}/></button></header>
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
    {source&&<section>
      <strong>{t("当前文件语法为{0}",languageName(source))}</strong>
      <code>{source==="en"?EN_VERSION:VERSION}</code>
      <p>{t("保存时沿用原语法。要更换语法，请另存一份。")}</p>
      <label>{t("副本语法")}
        <select aria-label={t("副本语法")} value={copy} onChange={e=>setCopy(e.target.value as Syntax|"keep")}>
          <option value="keep">{t("保留原语法（{0}）",languageName(source))}</option>
          <SyntaxOptions/>
        </select>
      </label>
    </section>}
    <footer><button onClick={close} className={source?"":"cg-primary"}>{t("完成")}</button>
      {saveAs&&<button className="cg-primary" onClick={()=>{close();saveAs(copy==="keep"?undefined:copy);}}>{t("另存为…")}</button>}
    </footer>
  </dialog>;
}
