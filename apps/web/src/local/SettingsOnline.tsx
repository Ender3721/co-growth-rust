import {ManageButton,Status as SaveStatus} from "./manage/controls";
import {useManager,useSubmit} from "./manage/service";
import {useEffect,useState} from "react";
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
export function ProfileInfo({profile,disabled}:{profile:Profile;disabled:boolean}){
  return <div className="lc-profile-info">
    <AvatarControl initial={profile.avatar} disabled={disabled} name={profile.name} save={(avatar,signal)=>
      post("/online",avatar?{action:"portrait",avatar}:{action:"clearPortrait",confirmed:true},{signal})}/>
    <span>{profile.email}</span>
    <ManageButton to="password">{t("通过邮箱修改密码")}</ManageButton>
  </div>;
}
export function Personalization({profile,offline}:{profile:Profile;offline:boolean}){
  const gem=profile.gem,m=useManager(),submit=useSubmit();
  const [portrait,show]=useState(false);
  const [anonymous,set]=useState(profile.preferences.anonymous);
  useEffect(()=>set(profile.preferences.anonymous),[profile.preferences.anonymous]);
  return <section className="settings-section">
    <h3>{t("个性化")}</h3>
    <div className="lc-profile-gem">
      <GemArtwork gem={gem} size={gem?.ready?100:56}/>
      <div>{gem?.ready&&gem.appearance?<><button type="button" className="lc-site-action" aria-expanded={portrait} onClick={()=>show(!portrait)}>
        {t(portrait?"收起个人画像":"查看个人画像")}</button>
        {portrait&&<p>{personalGemPortrait(gem.appearance)}</p>}</>:!gem?.ready&&
        <ManageButton to={{page:"gem",mode:"claim"}}>{t("领取你的宝石")}</ManageButton>}
        <label className="lc-anonymous"><input type="checkbox" checked={anonymous} disabled={offline||submit.busy}
          onChange={e=>{
            if(!m.unlocked){m.open("gem");return;}
            const next=e.target.checked;
            void submit.run(async call=>{
              await call({action:"gemPreference",body:{anonymous:next}});
              set(next);m.refresh();return t("展示偏好已保存");
            });
          }}/>{t("匿名参与（不展示宝石）")}</label>
        <SaveStatus {...submit}/>
      </div>
    </div>
    <div className="lc-buttons"><ManageButton to="gem">{t("遇见的宝石")}</ManageButton>
      <ManageButton to="background">{t("前往个人背景卡")}</ManageButton></div>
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
      <div className="lc-buttons"><ManageButton to="contact">{t("联系方式与隐私政策")}</ManageButton>
        <ManageButton to="feedback">{t("反馈")}</ManageButton></div>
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
      <ManageButton to="usage">{t("查看账号用量明细")}</ManageButton>
    </section>
    {profile&&(profile.management||profile.developer)&&<div className="lc-buttons">
      {profile.developer&&<ManageButton to="developer">{t("开发者选项")}</ManageButton>}
      {profile.management&&<ManageButton to="management"><ShieldCheck size={15}/>{t("管理者选项")}</ManageButton>}
    </div>}
  </>;
}
