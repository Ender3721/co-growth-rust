import {ManageButton} from "./manage/controls";
import {useManager} from "./manage/service";
import {useEffect} from "react";
import {t} from "../i18n";
import {useState,type ReactNode} from "react";
import {Blocks,BookOpen,Database,Network,Palette,Sparkles} from "lucide-react";
import {setChildToParentArrows,useChildToParentArrows} from "../graphArrowPreference";
import {SkinView} from "../SkinView";
import {saveDeviceSkin} from "./deviceSkin";
import {LanguageChoice} from "./LanguageChoice";
import {TextSizeSetting} from "../workbench-ui";
import {Personalization,PlatformUsage,Version,type Profile} from "./SettingsOnline";
import type {AccountControls} from "./useAccount";
import {useRead} from "./online/service";
import {Status} from "./online/Status";
import {mobileModel,type Runtime} from "./runtime";
import {useModuleChanges} from "./RuntimeInspector";
import "./settings.css";
import {ModelAccess,useModelAccess} from "./ModelAccess";

const tabs=[["basic","基础设置"],["advanced","进阶设置"],["platform","平台信息"]] as const;
type Props={
  data:Runtime;apply:(next:Runtime)=>void;configure:(id:string)=>void;
  busy:boolean;spaceName:string;
  visibility:(hide:boolean)=>void;account:AccountControls;
  open:(panel:"canvases"|"tools"|"study")=>void;
  children:(profile?:Profile)=>ReactNode;
};
export function LocalSettings({data:r,apply,configure,busy,spaceName,visibility,account,open,children}:Props){
  const [category,select]=useState(0);
  const profile=useRead<Profile>(account.workspaceAccess&&!account.offline&&r.enabled.includes("online.gateway")?{action:"profile"}:null);
  const management=useManager();
  useEffect(()=>{
    if(profile.data?.name&&account.device?.account)account.updateName(account.device.account,profile.data.name);
  },[profile.data?.name,account.device?.account,account.updateName]);
  useEffect(()=>{if(management.revision)profile.reload();},[management.revision,profile.reload]);
  const offline=account.offline;
  const reverse=useChildToParentArrows();
  const change=useModuleChanges(r,apply);
  const personal=useModelAccess(category===1);
  const disabled=busy||change.busy;
  const {modules}=r.catalog;
  function panel(index:number,content:ReactNode){
    const id=tabs[index][0];
    return <div id={"settings-panel-"+id} className="settings-category-panel" role="tabpanel"
      aria-labelledby={"settings-tab-"+id} hidden={category!==index}>{content}</div>;
  }
  function provider(slot:string,label:string){
    const port=r.diagram.ports.find(p=>p.id===slot);
    const current=r.report.bound[slot]?.[0];
    if(!port)return null;
    const available=port.providers.filter(id=>modules[id]&&r.device.installed[id]);
    return <div className={"lc-preference"+(slot==="model"?" lc-model-switch":"")}>
      <strong>{label}</strong>
      {current&&available.length===1?<span>{t(modules[current].name)}</span>:<div className="lc-switch" role="group" aria-label={label}>
        {available.map(id=><button key={id} aria-pressed={current===id}
          disabled={disabled||current!==id&&(!port.connectable.includes(id)||r.offline&&r.network.includes(id))}
          onClick={()=>{if(current!==id)change.edit({op:"connect",slot,id});}}>{t(modules[id].name)}</button>)}
        {!current&&slot==="baseUI"&&<button onClick={()=>configure(port.consumer)}>{t("在构建空间恢复")}</button>}
      </div>}
    </div>;
  }
  return <>
    <div className="settings-category-tabs" role="tablist" aria-label={t("设置分类")}>
      {tabs.map(([id,label],i)=><button key={id} id={"settings-tab-"+id} role="tab"
        aria-controls={"settings-panel-"+id} aria-selected={category===i} tabIndex={category===i?0:-1}
        onClick={()=>select(i)} onKeyDown={e=>{
          const next=({ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1} as Record<string,number>)[e.key];
          if(next===undefined)return;
          e.preventDefault();select(next);document.getElementById("settings-tab-"+tabs[next][0])?.focus();
        }}>{t(label)}</button>)}
    </div>
    {change.error&&<p role="alert">{change.error} <button onClick={change.retry}>{t("重新载入配置")}</button></p>}
    {panel(0,<>
      {children(profile.data)}
      {account.workspaceAccess&&<Status {...profile}/>}
      {profile.data?<Personalization profile={profile.data} offline={offline}/>:account.device&&<section className="settings-section">
        <h3>{t("个性化")}</h3><ManageButton to="gem">{t("个性宝石")}</ManageButton><ManageButton to="background">{t("个人背景卡")}</ManageButton>
      </section>}
      <section className="settings-section">
        <h3><Palette size={18}/>{t("外观与显示")}</h3>
        <div className="lc-preference"><strong>{t("界面语言")}</strong><LanguageChoice/></div>
        {r.enabled.includes("ui.custom")?<>
          <TextSizeSetting/>
          <details className="lc-subtool"><summary>{t("客户端皮肤")}</summary><SkinView embedded persist={saveDeviceSkin} onBack={()=>{}}/></details>
        </>:<button className="lc-configure" onClick={()=>configure("ui.custom")}>{t("恢复排版方案")}</button>}
        {provider("baseUI",t("画布工作栏"))}
        <label className="lc-choice"><input type="checkbox" checked={r.hideOffline} disabled={disabled}
          onChange={e=>visibility(e.currentTarget.checked)}/>{t("离线时隐藏不可用的模块")}</label>
      </section>
      <section className="settings-section">
        <h3><BookOpen size={18}/>{t("新手指引")}</h3>
        <details className="lc-subtool"><summary>{t("从哪里开始")}</summary>
          <ol className="lc-guide-steps">
            <li>{t("在「我的画布」新建一幅画布，双击空白处写下第一张卡片。")}</li>
            <li>{t("在「其他功能」选文本分点，把笔记分成卡片。")}</li>
            <li>{t("在卡片库勾选学习，再到「交互学习」开始阅读。")}</li>
          </ol>
          <div className="lc-buttons">
            {r.enabled.includes("canvas.library")&&<button type="button" onClick={()=>open("canvases")}>{t("我的画布")}</button>}
            <button type="button" onClick={()=>open("tools")}>{t("其他功能")}</button>
            {r.enabled.includes("study.session")&&<button type="button" onClick={()=>open("study")}>{t("交互学习")}</button>}
          </div>
        </details>
        <div className="lc-buttons">
          <ManageButton to="feedback">{t("反馈")}</ManageButton>
        </div>
      </section>
      <section className="settings-section">
        <h3>{t("快捷入口")}</h3>
        <div className="lc-buttons">
          <button type="button" onClick={()=>{select(1);requestAnimationFrame(()=>document.getElementById("lc-model-settings")?.scrollIntoView());}}>{t("配置模型与 API")}</button>
          <button type="button" disabled={disabled} onClick={()=>configure("all")}>{t("进入构建空间")}</button>
        </div>
      </section>
    </>)}
    {panel(1,<>
      <section className="settings-section">
        <h3><Blocks size={18}/>{t("构建空间")}</h3>
        <button className="lc-primary" disabled={disabled} onClick={()=>configure("all")}>{t("进入构建空间")}</button>
      </section>
      <section id="lc-model-settings" className="settings-section">
        <h3><Sparkles size={18}/>{t("模型与 API")}</h3>
        <div className="lc-buttons">
          <ManageButton to="providers">{t("账号模型连接")}</ManageButton>
          <ManageButton to="keys">{t("平台 API 密钥")}</ManageButton>
          <ManageButton to="agents">{t("智能体协作")}</ManageButton>
        </div>
        {provider("model",t("解词模型"))}
        <p>{!r.enabled.includes("ai.explain")?t("解词已暂停，可在构建空间恢复。"):
          r.report.bound.model?.[0]==="ai.personal"?t("发送前会显示服务地址和你勾选的内容。"):
          r.report.bound.model?.[0]==="ai.hosted"?t("每次生成前需确认发送的词句和上下文。"):
          mobileModel(r.report.bound.model?.[0]??"")?t("本机模型需要另行安装。手机本地版未附带模型，文字和画布编辑不受影响。"):t("使用本机模型时，词句和上下文留在这台设备上。")}</p>
        {category===1&&<ModelAccess state={personal} disabled={disabled} selected={r.report.bound.model?.[0]==="ai.personal"}/>}
      </section>
      <section className="settings-section">
        <h3>{t("提问入口")}</h3>
        <div className="lc-buttons">
          <ManageButton to="preferences">{t("提问偏好与提示词")}</ManageButton>
          <ManageButton to="sources">{t("按提问入口配置资料")}</ManageButton>
        </div>
      </section>
      <section className="settings-section">
        <h3><Network size={18}/>{t("高级选项")}</h3>
        <ManageButton to="schedule">{t("协作记录")}</ManageButton>
        <label className="lc-choice"><input type="checkbox" checked={reverse}
          onChange={e=>setChildToParentArrows(e.currentTarget.checked)}/>{t("关系箭头由子指向父")}</label>
        <p>{t("只改变箭头的显示方向，文件中的关系保持不变。")}</p>
      </section>
    </>)}
    {panel(2,<>
      <Version version={r.appVersion} count={r.enabled.length} offline={offline}/>
      <PlatformUsage profile={profile.error?undefined:profile.data} active={category===2} offline={offline}/>
      <section className="settings-section">
        <h3><Database size={18}/>{t("本机存储")}</h3>
        <p>{t("当前空间为「{0}」。卡片、联图和画布保存在本机资料库。",spaceName)}</p>
        <p>{t("图文档记录和缩略图只保存在这台设备上。")}</p>
      </section>
    </>)}
    {change.review}
  </>;
}
