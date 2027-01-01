import {useState,type ReactNode} from "react";
import {ExternalLink,Monitor,RefreshCw,ShieldCheck} from "lucide-react";
import {api,post} from "../api";
import {GemArtwork} from "../PersonalGem";
import {personalGemPortrait} from "../personalGemPortrait";
import type {GemSnapshot} from "../personalGemTypes";
import {t,intlLocale} from "../i18n";
import {nativePlatform} from "../nativeFiles";
import {useRead} from "./online/service";
import {Status} from "./online/Status";
import {AvatarControl} from "./online/AvatarControl";
export type Profile={email:string;name:string;avatar:string|null;gem:GemSnapshot;
  preferences:{anonymous:boolean};management:boolean;developer:boolean};
type Tokens={input_tokens:number;output_tokens:number;cached_input_tokens:number;model_requests:number};
type Usage={today:Tokens;total:Tokens;day:string;canvases:{used:number;limit:number|null};
  total_cache_usage:{hit_rate:number|null;status:string}};
const website="https://co-growth.cn/";
export function SiteAction({section,children,offline,className=""}:{
  children:ReactNode;section:string;offline:boolean;className?:string;
}){
  return <a href={offline?undefined:website+"#"+section} aria-disabled={offline} target="_blank"
    rel="noreferrer noopener" className={"lc-site-action "+className}>
    {children}<ExternalLink size={14}/>{offline&&<small>{t("离线")}</small>}
  </a>;
}
export function ProfileInfo({profile,disabled}:{profile:Profile;disabled:boolean}){
  return <div className="lc-profile-info">
    <AvatarControl initial={profile.avatar} disabled={disabled} name={profile.name} save={(avatar,signal)=>
      post("/online",avatar?{action:"portrait",avatar}:{action:"clearPortrait",confirmed:true},{signal})}/>
    <span>{profile.email}</span>
    <SiteAction offline={disabled} section="settings/account">{t("通过邮箱修改密码")}</SiteAction>
  </div>;
}
export function Personalization({profile,offline}:{profile:Profile;offline:boolean}){
  const gem=profile.gem;
  return <section className="settings-section">
    <h3>{t("个性化")}</h3>
    <div className="lc-profile-gem">
      <GemArtwork gem={gem} size={gem?.ready?100:56}/>
      <div>{gem?.ready&&gem.appearance?<p>{personalGemPortrait(gem.appearance)}</p>:
        <SiteAction section="settings/profile" offline={offline}>{t("领取你的宝石")}</SiteAction>}
        <p>{profile.preferences.anonymous?t("匿名参与（不展示宝石）"):t("团队卡片展示宝石")}</p>
      </div>
    </div>
    <div className="lc-buttons"><SiteAction section="settings/profile" offline={offline}>{t("匿名设置与遇见的宝石")}</SiteAction>
      <SiteAction section="cards-background" offline={offline}>{t("前往个人背景卡")}</SiteAction></div>
  </section>;
}
export function Version({version,count,offline}:{version:string;count:number;offline:boolean}){
  const [latest,set]=useState("");
  const [busy,wait]=useState(false),[error,fail]=useState(false);
  async function check(){
    if(offline||busy)return;
    wait(true);fail(false);set("");
    try{
      const data=await api<{version:string}>("/runtime/windows-release",{cache:"no-store"});
      if(!/^\d+\.\d+\.\d+$/.test(data.version))throw Error();
      set(data.version);
    }catch{fail(true);}finally{wait(false);}
  }
  return <section className="settings-section">
    <h3><Monitor size={18}/>{t("版本信息")}</h3>
    <div className="lc-preference"><strong>{t("Co-Growth 本地版")}</strong><span className="lc-app-version">v{version}</span>
      {!nativePlatform&&<button type="button" className="lc-configure" disabled={offline||busy} onClick={()=>void check()}>
        <RefreshCw size={14}/>{t(busy?"正在检查更新…":"检查更新")}</button>}
    </div>
    {latest&&<p role="status">{latest.localeCompare(version,"en",{numeric:true})>0?
      <a className="lc-site-action" href={offline?undefined:website+"downloads/local-windows"} target="_blank" rel="noreferrer noopener">{t("下载新版")} v{latest}<ExternalLink size={14}/></a>:t("当前已是最新版本")}</p>}
    {error&&<p role="alert">{t("更新检查失败，请重试。")}</p>}
    <div className="lc-preference"><strong>{t("已启用模块")}</strong><span>{count} {t("个")}</span></div>
  </section>;
}
export function PlatformUsage({profile,active,offline}:{profile?:Profile;active:boolean;offline:boolean}){
  const query=useRead<Usage>(profile&&active?{action:"platformUsage"}:null);
  const data=query.data,cache=data?.total_cache_usage;
  const tokens=(r:Tokens)=>r.input_tokens.toLocaleString(intlLocale())+" / "+r.output_tokens.toLocaleString(intlLocale())+" token";
  return <>
    <section className="settings-section">
      <h3>{t("联系我们")}</h3>
      <div className="lc-buttons"><SiteAction section="settings/contact" offline={offline}>{t("联系方式与隐私政策")}</SiteAction>
        <SiteAction section="settings/feedback" offline={offline}>{t("反馈")}</SiteAction></div>
    </section>
    <section className="settings-section">
      <h3>{t("平台用量")}</h3>
      {profile&&<Status {...query}/>}
      {data&&<>
        <div className="lc-preference"><strong>{t("今日输入 / 输出")}</strong><span>{tokens(data.today)}</span></div>
        <div className="lc-preference"><strong>{t("累计输入 / 输出")}</strong><span>{tokens(data.total)}</span></div>
        <div className="lc-preference"><strong>{t("总缓存命中率")}</strong><span>{cache?.hit_rate!=null?
          cache.hit_rate.toLocaleString(intlLocale(),{maximumFractionDigits:1})+"%"+(cache.status==="partial"?" · "+t("部分上报"):""):t("暂无记录")}</span></div>
        <small>{t("仅统计平台已记录的请求。")}</small>
      </>}
      <SiteAction section="settings/usage" offline={offline}>{t("查看账号用量明细")}</SiteAction>
    </section>
    {profile&&(profile.management||profile.developer)&&<div className="lc-buttons">
      {profile.developer&&<SiteAction section="developer" offline={offline}>{t("开发者选项")}</SiteAction>}
      {profile.management&&<SiteAction section="settings/management" offline={offline}><ShieldCheck size={15}/>{t("管理者选项")}</SiteAction>}
    </div>}
  </>;
}
