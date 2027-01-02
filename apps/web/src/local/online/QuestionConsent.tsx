import {useCallback,useEffect,useLayoutEffect,useRef,useState} from "react";
import {questionConsentSchema} from "@co-growth/contracts/question-sources";
import {t} from "../../i18n";

type Transport=(agreed:boolean|undefined,signal:AbortSignal)=>Promise<unknown>;
type Send=(saved:boolean)=>void;

// Before sending, ask only if this account has no saved choice. The server also
// validates each saved choice, including after revocation from another device.
export function useQuestionConsent(scope:string,transport:Transport){
  const [agreed,set]=useState(false),[busy,wait]=useState(false),[error,warn]=useState("");
  const [prompt,show]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const send=useRef<Send|null>(null);
  const refresh=useCallback(async(value?:boolean)=>{
    if(!scope||pending.current)return false;
    const request=pending.current=new AbortController();
    const {signal}=request;
    wait(true);warn("");
    try{
      const result=questionConsentSchema.parse(await transport(value,signal));
      if(signal.aborted)return false;
      set(result.agreed);
      return result.agreed===value;
    }catch{
      if(!signal.aborted){
        if(value===undefined)set(false);
        warn(t(value===undefined?"无法读取同意设置，可在发送时单次确认。":"未能更改同意设置，请重试。"));
      }
      return false;
    }finally{if(pending.current===request){pending.current=null;wait(false);}}
  },[scope,transport]);
  useLayoutEffect(()=>{
    set(false);wait(false);show(false);warn("");
    if(!scope)return;
    const reload=()=>{if(!send.current)void refresh();};
    reload();window.addEventListener("focus",reload);
    return ()=>{window.removeEventListener("focus",reload);pending.current?.abort();pending.current=null;send.current=null;};
  },[scope,refresh]);
  function request(action:Send){
    if(!scope||pending.current||send.current)return;
    if(agreed){action(true);return;}
    send.current=action;show(true);
  }
  function close(){show(false);send.current=null;}
  async function accept(remember:boolean){
    if(remember&&!await refresh(true))return;
    const action=send.current;
    close();action?.(remember);
  }
  const controls=<>{agreed&&<button type="button" className="qa-forget" disabled={busy} onClick={()=>void refresh(false)}>
    {t("撤回账号同意")}</button>}
    {!prompt&&error&&<small role="alert">{error}</small>}
    {prompt&&<ConsentPrompt busy={busy} error={error} cancel={close} accept={accept}/>}</>;
  return {request,busy,controls,refresh};
}

function ConsentPrompt({busy,error,cancel,accept}:{busy:boolean;error:string;cancel:()=>void;accept:(remember:boolean)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const node=dialog.current!;node.showModal();return ()=>node.close();},[]);
  return <dialog ref={dialog} className="qa-consent-dialog" aria-label={t("确认发送")}
    onCancel={event=>{event.preventDefault();if(!busy)cancel();}}>
    <h3>{t("确认发送")}</h3>
    <p>{t("将问题、图片和所选参考资料发送给回答模型。选择记住后，此同意适用于本账号在所有设备和模型上的知我问答，可随时撤回。")}</p>
    {error&&<small role="alert">{error}</small>}
    <footer><button type="button" disabled={busy} onClick={cancel}>{t("取消")}</button>
      <button type="button" disabled={busy} onClick={()=>accept(false)}>{t("仅同意本次")}</button>
      <button type="button" className="qa-accept" disabled={busy} onClick={()=>accept(true)}>{t("同意并记住本账号")}</button>
    </footer>
  </dialog>;
}
