import { useEffect, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { t, useUiLanguage } from "../../i18n";
import { copyPlainText } from "../../textClipboard";
import { UI } from "../presentation";
import { markdownReference, type ObjectReference } from "./model";

export * from "./model";

export function objectLabel(kind:ObjectReference["kind"]) {
  return kind==="canvas" ? t("画布") : kind==="graph" ? t("联图") : t("卡片");
}
export function openReference(target:ObjectReference) {
  window.dispatchEvent(new CustomEvent<ObjectReference>("cg-memory-link",{detail:target}));
}

export function CopyReference({owner,title,compact=false}:{owner:ObjectReference;title:string;compact?:boolean}) {
  useUiLanguage();
  const [result,setResult] = useState<""|"ok"|"failed">("");
  const busy = useRef(false);
  useEffect(()=>{
    if (!result) return;
    const timer = window.setTimeout(()=>setResult(""),2200);
    return ()=>window.clearTimeout(timer);
  },[result]);
  const label = result==="ok" ? t("引用已复制") : result==="failed" ? t("复制失败") : t("复制{0}引用",objectLabel(owner.kind));
  async function copy(button:HTMLButtonElement) {
    if (busy.current) return;
    const value = markdownReference(owner,title);
    if (!value) { setResult("failed"); return; }
    busy.current=true;
    try { await copyPlainText(value,button.closest("dialog") || document.body); setResult("ok"); }
    catch { setResult("failed"); }
    finally { busy.current=false; }
  }
  return <UI.Button type="button" className={compact ? "icon-button" : "secondary-button inline compact"}
    aria-label={label} title={label} onClick={event=>{event.stopPropagation();void copy(event.currentTarget);}}>
    {result==="ok" ? <Check size={16}/> : <Link2 size={16}/>}
    {!compact && <span aria-live="polite">{result ? label : t("复制引用")}</span>}
    {compact && result==="failed" && <span role="alert">!</span>}
  </UI.Button>;
}
