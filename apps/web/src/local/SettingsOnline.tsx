import {ManageButton,Status as SaveStatus} from "./manage/controls";
import {useManager,useSubmit} from "./manage/service";
import {useEffect,useState} from "react";
import {ExternalLink,Monitor,RefreshCw,ShieldCheck} from "lucide-react";
import {api,post} from "../api";
import {GemArtwork,PersonalGemPreview} from "../PersonalGem";
import {GemCollection} from "./manage/GemCollection";
import type {GemSnapshot} from "../personalGemTypes";
import {t,intlLocale} from "../i18n";
import {nativePlatform} from "../nativeFiles";
import {useRead} from "./online/service";
import {Status} from "./online/Status";
import {AvatarControl} from "./online/AvatarControl";
export type Profile={email:string;name:string;avatar:string|null;gem:GemSnapshot;
  preferences:{anonymous:boolean};management:boolean;developer:boolean};
import {cacheRate,tokenPair,SourceUsage,type Metric,type TokenPeriod} from "./UsageBreakdown";
type Usage={today:TokenPeriod;total:TokenPeriod;day:string;canvases:Metric;
  monthly?:{period_start:string;period_end:string;metrics:{cards:Metric;linked_graphs:Metric}};
  daily_budget_cny?:number|null;budget_remaining_cny?:number|null;
  total_cache_usage:{hit_rate:number|null;status:string}};
const website="https://co-growth.cn/";
export function ProfileInfo({profile,disabled}:{profile:Profile;disabled:boolean}){
  const manager=useManager();
  return <div className="lc-profile-info">
    <AvatarControl initial={profile.avatar} disabled={disabled} name={profile.name} save={async(avatar,signal)=>{
      const result=await post<{avatar:string|null}>("/online",avatar?{action:"portrait",avatar}:{action:"clearPortrait",confirmed:true},{signal});
      signal.throwIfAborted();
      if(result.avatar===avatar)manager.refresh();
      return result;
    }}/>
    <span>{profile.email}</span>
    <ManageButton to="password">{t("通过邮箱修改密码")}</ManageButton>
  </div>;
}
export function Personalization({profile,offline}:{profile:Profile;offline:boolean}){
  const gem=profile.gem,m=useManager(),submit=useSubmit();
  const [anonymous,set]=useState(profile.preferences.anonymous);
  useEffect(()=>set(profile.preferences.anonymous),[profile.preferences.anonymous]);
  function changeAnonymous(next:boolean){
    if(offline||submit.busy)return;
    const before=anonymous;
    set(next);
    void submit.run(async(call,signal)=>{
      try{
        const result=await call<{preferences:{anonymous:boolean}}>({action:"gemPreference",body:{anonymous:next}});
        signal.throwIfAborted();
        if(result.preferences.anonymous!==next)throw Error(t("未能保存匿名偏好，请重试。"));
        m.refresh();
        return t("展示偏好已保存");
      }catch(error){
        if(!signal.aborted)set(before);
        throw error;
      }
    });
  }
  return <section className="settings-section lc-personalization">
    <h3>{t("个性化")}</h3>
    {gem?.ready&&gem.appearance?<PersonalGemPreview gem={gem}/>:<div className="lc-profile-gem">
      <GemArtwork size={70}/>
      <div><p>{t("完成性格、学习和工作取向三份量表后就能生成你的宝石。")}</p>
        <ManageButton to={{page:"gem",mode:"claim"}}>{t("领取你的宝石")}</ManageButton>
      </div>
    </div>}
    <div className="lc-gem-preferences">
      <label className="lc-anonymous"><input type="checkbox" checked={anonymous} disabled={offline||submit.busy}
        onChange={e=>changeAnonymous(e.target.checked)}/>{t("匿名参与（不展示宝石）")}</label>
      <ManageButton to="background">{t("前往个人背景卡")}</ManageButton>
    </div>
    <SaveStatus {...submit}/>
    {!offline&&<GemCollection/>}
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
    <div className="lc-preference lc-version-line"><strong>{t("Co-Growth 本地版")}</strong><span className="lc-app-version">v{version}</span>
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
  const data=query.data,cache=data?.total_cache_usage,month=data?.monthly;
  const count=(metric:Metric)=>metric.used.toLocaleString(intlLocale())+" / "+(metric.limit===null?t("不限"):metric.limit.toLocaleString(intlLocale()));
  return <>
    <section className="settings-section">
      <h3>{t("联系我们")}</h3>
      <div className="lc-buttons"><ManageButton to="contact">{t("联系方式与隐私政策")}</ManageButton>
        <ManageButton to="feedback">{t("反馈")}</ManageButton></div>
    </section>
    <section className="settings-section">
      <div className="lc-preference lc-usage-heading">
        <h3>{t("平台用量")}</h3>
        {profile&&<button type="button" onClick={query.reload} disabled={query.busy||offline}><RefreshCw size={14}/>{t("刷新平台用量")}</button>}
      </div>
      {!profile&&<p>{t(offline?"联网后可查看账号用量。":"登录并开启本机联网后可查看账号用量。")}</p>}
      {profile&&<Status {...query}/>}
      {data&&!query.error&&<>
        {month&&<p>{t("北京时间 {0} 起，{1} 零点重置",month.period_start,month.period_end)}</p>}
        <div className="lc-preference"><strong>{t("当前画布")}</strong><span>{count(data.canvases)}</span></div>
        {month&&<>
          <div className="lc-preference"><strong>{t("卡片月新增")}</strong><span>{count(month.metrics.cards)}</span></div>
          <div className="lc-preference"><strong>{t("联图月新增")}</strong><span>{count(month.metrics.linked_graphs)}</span></div>
        </>}
        {data.daily_budget_cny!=null&&data.budget_remaining_cny!=null&&<div className="lc-preference">
          <strong>{t("今日剩余额度")}</strong><span>¥{data.budget_remaining_cny.toLocaleString(intlLocale(),{maximumFractionDigits:4})} / ¥{data.daily_budget_cny}</span>
        </div>}
        <h4>{t("Token 与用量")} · {data.day}</h4>
        <div className="lc-preference"><strong>{t("今日输入 / 输出")}</strong><span>{tokenPair(data.today)}</span></div>
        <div className="lc-preference"><strong>{t("累计输入 / 输出")}</strong><span>{tokenPair(data.total)}</span></div>
        <div className="lc-preference"><strong>{t("今日缓存命中率")}</strong><span>{cacheRate(data.today)}</span></div>
        <div className="lc-preference"><strong>{t("总缓存命中率")}</strong><span>{cache?.hit_rate!=null&&cache.hit_rate>=0&&cache.hit_rate<=100?
          cache.hit_rate.toLocaleString(intlLocale(),{maximumFractionDigits:1})+"%"+(cache.status==="partial"?" · "+t("部分上报"):""):t("暂无可计算数据")}</span></div>
        <small>{t("命中率仅按已上报缓存数据的输入 Token 计算。")}</small>
        <SourceUsage today={data.today} total={data.total}/>
      </>}
      <ManageButton to="usage">{t("查看账号用量明细")}</ManageButton>
    </section>
    {profile&&(profile.management||profile.developer)&&<div className="lc-buttons">
      {profile.developer&&<ManageButton to="developer">{t("开发者选项")}</ManageButton>}
      {profile.management&&<ManageButton to="management"><ShieldCheck size={15}/>{t("管理者选项")}</ManageButton>}
    </div>}
  </>;
}
