import {ArrowUpRight,Cloud,HardDrive,LoaderCircle} from "lucide-react";
import {useGraphFiles} from "./cgraph";
import {intlLocale,t,useUiLanguage} from "../i18n";
import {LanguageChoice} from "./LanguageChoice";

import {Workbench} from "./Workbench";
import {Brand} from "./Brand";
import {SyncProgress} from "./SyncProgress";
import "./account.css";

export function LocalApp(){
  useUiLanguage();
  const files=useGraphFiles(),a=files.account;
  if(a.page==="work")return <Workbench key={a.device?.id||"guest"} account={a}/>;
  return <main className="login-shell lc-entry-page">
    <section className="login-brand"><Brand size={116}/><div><strong>Co-Growth</strong><span>{t("卡片、联图与画布")}</span></div></section>
    <section className="login-panel" aria-live="polite">
      <div className="lc-language-row"><strong>{t("本地版")}</strong><LanguageChoice/></div>
      <div className="login-heading">
        {a.page==="welcome"?<>
          <h1>{t("进入你的知识空间")}</h1>
          <p>{t("本机资料和账号资料分开保存。稍后也可以在设置里登录。")}</p>
        </>:a.page==="authorizing"?<>
          <h1>{t("确认本机登录")}</h1><p>{t("在网页核对账号和确认码，再选择是否同步个人空间、允许离线使用。")}</p>
        </>:a.page==="locked"?<>
          <h1>{t("从本地版重新打开")}</h1>
          <p>{t("当前页面没有本机访问权限。请重新打开 Co-Growth 本地版。")}</p>
        </>:<h1>{a.page==="initial"&&a.device?.personal?t("正在同步个人空间"):t("正在打开本机库…")}</h1>}
      </div>
      {a.page==="welcome"?<>
        <button className="primary-button lc-choice-login lc-connect" onClick={()=>void a.login()} disabled={a.busy} aria-label={t("登录并同步")}>
          <Cloud size={18}/>{a.busy?t("正在连接…"):t("登录并同步")}
        </button>
        <button className="secondary-button lc-choice-login" onClick={a.guest} disabled={a.busy} aria-label={t("暂不登录，直接使用")}>
          <HardDrive size={18}/>{t("暂不登录，直接使用")}
        </button>
        <button className="lc-plain" onClick={files.open}>{t("打开 .cgraph 或 .cgraphx 图文档")}</button>
        <p className="lc-hint">{t("免登录时，资料只保存在这台设备上。")}</p>
      </>:a.page==="authorizing"&&a.pair?<>
        <strong className="lc-pair">{a.pair.code}</strong>
        <small>{t("确认码有效至 {0}。确认后请回到这里。",new Date(a.pair.expires).toLocaleTimeString(intlLocale()))}</small>
        <a className="primary-button lc-choice-login lc-connect" href={a.pair.url} rel="noopener noreferrer" target="_blank">{t("打开网页登录")} <ArrowUpRight size={17}/></a>
        <button className="lc-plain" onClick={()=>void a.cancel()} disabled={a.busy}>{t("取消登录")}</button>
      </>:a.page==="locked"?<button className="secondary-button lc-choice-login" onClick={()=>location.reload()}>{t("重试连接")}</button>:<>
        {a.page==="initial"&&a.device?.personal?<><SyncProgress progress={a.progress}/>
          <button type="button" className="primary-button lc-choice-login" onClick={a.skip}><HardDrive size={17}/>
            {a.progress?.downloaded?t("查看已同步内容"):t("先进入工作台")}</button>
          <p className="lc-hint">{t("同步会在后台继续，不影响已保存的内容。")}</p>
        </>:<><LoaderCircle className="lc-loading" size={21}/>
          {a.page==="initial"&&<button className="lc-plain" onClick={a.skip}>{t("先使用本机内容")}</button>}</>}
      </>}
      {a.notice&&a.page!=="locked"&&<p className="lc-entry-note" role="status">{a.notice}</p>}
    </section>
  </main>;
}
