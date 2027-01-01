import {useEffect,useRef,useState,type FormEvent} from "react";
import {ArrowUpRight,ChevronRight,LoaderCircle} from "lucide-react";
import {intlLocale,t} from "../i18n";
import {post} from "../api";
import {failure} from "./repository";
import type {AccountControls} from "./useAccount";
import {Documents,usePolicies} from "./manage/Policies";
import "./local-auth.css";

type Mode="login"|"register"|"verify"|"reset";
type Action=Mode|"resend"|"resetCode";
type Receipt={ok:boolean;code?:string;verify?:boolean;approved?:boolean};
const headings={login:"登录并授权这台设备",register:"注册并登录",verify:"确认邮箱",reset:"重置密码"};
const errors:Record<string,string>={
  invalid_credentials:"邮箱或密码不正确。",email_unavailable:"这个邮箱已注册，请直接登录。",
  email_verification_invalid:"邮箱验证码错误或过期。",password_reset_invalid:"重置码错误或过期。",
  password_reset_unavailable:"当前无法通过邮件重置密码。",policy_consent_outdated:"协议已更新，请重新阅读并同意。",
  rate_limited:"请稍后重试。",invalid_request:"请检查邮箱、密码和输入格式。"
};
export function LocalAuth({account:a}:{account:AccountControls}){
  const pair=a.pair!;
  const [mode,stage]=useState<Mode>("login"),[email,set]=useState("");
  const [offline,grant]=useState(false),[personal,sync]=useState(true),[online,connect]=useState(true);
  const [workspace,allow]=useState(false),[manage,unlock]=useState(false);
  const [agree,accept]=useState(false),[cross,consent]=useState(false),[approved,finish]=useState(false);
  const [error,warn]=useState(""),[note,report]=useState(""),[busy,wait]=useState(false);
  const auth=mode==="login"||mode==="register";
  const policies=usePolicies(auth);
  const form=useRef<HTMLFormElement>(null),task=useRef<AbortController|null>(null);
  useEffect(()=>()=>task.current?.abort(),[]);
  function change(next:Mode){
    if(task.current)return;
    stage(next);warn("");report("");consent(false);accept(false);
  }
  const current=policies.data;
  const permitted=!!(current&&agree&&offline&&(!current.requires_cross_border_consent||cross));
  const disabled=busy||approved;
  async function perform(action:Action,e?:FormEvent){
    e?.preventDefault();
    if(task.current||approved||!form.current)return;
    const address=form.current.elements.namedItem("email")as HTMLInputElement;
    if(!address.reportValidity())return;
    const input=new FormData(form.current);
    const code=String(input.get("code")||"").trim();
    const payload:Record<string,unknown>={action,email:email.trim(),pair:pair.code};
    const send=action==="resend"||action==="resetCode";
    warn("");report("");
    if(!send){
      if(action==="verify"||action==="reset")payload.code=code;
      if(action!=="verify"){
        const field=form.current.elements.namedItem("password")as HTMLInputElement;
        if(action!=="login"&&field.value!==input.get("repeat")){warn(t("两次密码不一致。"));return;}
        payload.password=field.value;field.value="";
        const second=form.current.elements.namedItem("repeat")as HTMLInputElement|null;
        if(second)second.value="";
      }
      if(auth){
        if(!permitted||!current){warn(t("请阅读协议并确认设备授权。"));return;}
        if(action==="register")Object.assign(payload,{name:input.get("name"),referral:input.get("referral")});
        Object.assign(payload,{terms:current.documents.terms.version,privacy:current.documents.privacy.version,
          crossBorder:cross,offline,online,personal,workspace:online&&personal&&workspace,manage:online&&manage});
      }
    }
    const abort=task.current=new AbortController();
    wait(true);
    try{
      const promise=post<Receipt>("/session/confirm",payload,{signal:abort.signal});
      delete payload.password;
      const reply=await promise;
      if(abort.signal.aborted)return;
      if(reply.verify||reply.code==="email_verification_required"){
        stage("verify");accept(false);consent(false);
        report(t(reply.verify?"验证码已发送，请查看邮箱。":"该邮箱尚未验证，请获取验证码。"));return;
      }
      if(!reply.ok){
        if(reply.code==="policy_consent_outdated"){accept(false);consent(false);policies.reload();}
        warn(t(errors[reply.code||""]||"未完成，请稍后再试。"));return;
      }
      if(reply.approved){finish(true);return;}
      if(send){report(t("若邮箱可用，验证码将发送到该邮箱。"));return;}
      stage("login");accept(false);consent(false);
      report(t(action==="verify"?"邮箱验证成功，请登录。":"密码已重置，请使用新密码登录。"));
    }catch(e){if(!abort.signal.aborted)warn(failure(e));}
    finally{if(!abort.signal.aborted){wait(false);task.current=null;}}
  }
  if(approved)return <p className="lc-auth-pending" role="status"><LoaderCircle className="lc-loading" size={20}/>{t("正在打开你的个人空间…")}</p>;
  return <>
    <form ref={form} className="lc-auth" onSubmit={e=>void perform(mode,e)}>
      <div className="lc-auth-nav">
        <h1>{t(headings[mode])}</h1>
        <button type="button" onClick={()=>change(mode==="login"?"register":"login")} disabled={disabled}>
          {t(mode==="login"?"注册账号":"返回登录")}</button>
      </div>
      <label>{t("邮箱")}<input autoComplete="username" type="email" required disabled={disabled} maxLength={254} name="email" value={email} onChange={e=>set(e.target.value)}/></label>
      {mode==="register"&&<div className="lc-auth-row">
        <label>{t("显示名称（选填）")}<input name="name" maxLength={120} disabled={disabled}/></label>
        <label>{t("邀请码（选填）")}<input name="referral" maxLength={120} disabled={disabled}/></label>
      </div>}
      {!auth&&<div className="lc-auth-row"><label>{t("邮箱验证码")}
        <input name="code" key={mode} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" disabled={disabled}/></label>
        <button type="button" className="lc-auth-code" disabled={disabled||!email} onClick={()=>void perform(mode==="verify"?"resend":"resetCode")}>{t("获取验证码")}</button>
      </div>}
      {mode!=="verify"&&<div className="lc-auth-row" key={mode}>
        <label>{t(mode==="login"?"密码":"新密码")}
          <input type="password" autoComplete={mode==="login"?"current-password":"new-password"} required minLength={mode==="login"?1:8} maxLength={128}
            name="password" disabled={disabled} placeholder={mode==="login"?"":t("至少 8 位，包含字母和数字。")}/></label>
        {mode==="login"?<button type="button" className="lc-auth-code" disabled={disabled} onClick={()=>change("reset")}>{t("忘记密码")}</button>:
          <label>{t("再次输入密码")}<input type="password" required minLength={8} maxLength={128} name="repeat" autoComplete="new-password" disabled={disabled}/></label>}
      </div>}
      {auth&&<>
        <fieldset disabled={disabled}>
          <legend>{t("本机权限")}</legend>
          <label><input type="checkbox" checked={personal} onChange={e=>{sync(e.target.checked);allow(false);}}/>{t("在本机同步并保存个人空间")}</label>
          <label><input type="checkbox" checked={online} onChange={e=>{connect(e.target.checked);allow(false);unlock(false);}}/>{t("允许联网使用好友、广场和账号设置")}</label>
          {online&&personal&&<label><input type="checkbox" checked={workspace} onChange={e=>allow(e.target.checked)}/>{t("允许联网操作个人空间，包括分享、导入和提问")}</label>}
          {online&&<label><input type="checkbox" checked={manage} onChange={e=>unlock(e.target.checked)}/>{t("接下来 30 分钟编辑账号设置时免重复验证")}</label>}
          <label><input type="checkbox" checked={offline} required onChange={e=>grant(e.target.checked)}/>{t("我信任此设备，同意保存登录授权，最多可离线使用 30 天。")}</label>
        </fieldset>
        {policies.error?<div role="alert">{policies.error} <button type="button" onClick={policies.reload}>{t("重试")}</button></div>:
          current?<div className="lc-auth-terms">
            <Documents catalog={current}/>
            <label><input type="checkbox" checked={agree} required disabled={disabled} onChange={e=>accept(e.target.checked)}/>{t("我已阅读并同意服务条款和隐私政策")}</label>
            {current.requires_cross_border_consent&&<label><input type="checkbox" required disabled={disabled} checked={cross} onChange={e=>consent(e.target.checked)}/>
              {t("我已阅读并单独同意隐私政策中的跨境处理说明。")}</label>}
          </div>:<small>{t("正在读取协议…")}</small>}
      </>}
      {error&&<p role="alert" className="lc-entry-note">{error}</p>}
      {note&&<p role="status">{note}</p>}
      <button type="submit" className="primary-button lc-choice-login lc-connect" disabled={disabled||auth&&!current}>
        {busy?<LoaderCircle size={18} className="lc-loading"/>:<ChevronRight size={16}/>}{t(headings[mode])}</button>
    </form>
    <details className="lc-pair-option">
      <summary>{t("也可以用浏览器确认")}</summary>
      <strong className="lc-pair">{pair.code}</strong>
      <small>{t("确认码有效至 {0}。确认后请回到这里。",new Date(pair.expires).toLocaleTimeString(intlLocale()))}</small>
      <a className="secondary-button lc-choice-login" href={pair.url} rel="noopener noreferrer" target="_blank">{t("打开网页登录")} <ArrowUpRight size={16}/></a>
    </details>
    <button className="lc-plain" type="button" onClick={()=>void a.cancel()} disabled={busy||a.busy}>{t("取消登录")}</button>
  </>;
}
