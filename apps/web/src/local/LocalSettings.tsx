import {t} from "../i18n";
import {useState,type ReactNode} from "react";
import {ArrowRight,Blocks,Database,Monitor,Network,Palette,Search,SlidersHorizontal,Sparkles} from "lucide-react";
import {setChildToParentArrows,useChildToParentArrows} from "../graphArrowPreference";
import {SkinView} from "../SkinView";
import {saveDeviceSkin} from "./deviceSkin";
import {LanguageChoice} from "./LanguageChoice";
import type {Layout} from "../workbench-ui/layout";
import {mobileModel,phase,type Runtime} from "./runtime";
import {useModuleChanges} from "./RuntimeInspector";
import "./settings.css";
import {ModelAccess,useModelAccess} from "./ModelAccess";

const tabs=[["basic","基础设置"],["advanced","进阶设置"],["platform","平台信息"]] as const;
type Props={
  data:Runtime;apply:(next:Runtime)=>void;configure:(id:string)=>void;
  busy:boolean;spaceName:string;size:Layout["size"];resize:(size:Layout["size"])=>void;
  visibility:(hide:boolean)=>void;children:ReactNode;
};
export function LocalSettings({data:r,apply,configure,busy,spaceName,size,resize,visibility,children}:Props){
  const [category,select]=useState(0),[query,search]=useState("");
  const reverse=useChildToParentArrows();
  const change=useModuleChanges(r,apply);
  const personal=useModelAccess(category===0);
  const disabled=busy||change.busy;
  const {modules}=r.catalog;
  const extensions=Object.values(modules).filter(m=>m.layer==="extension");
  const matches=extensions.filter(m=>[m.scope,m.name,m.task,m.id,t(m.scope),t(m.name),t(m.task)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const scopes=Array.from(new Set(matches.map(m=>m.scope)));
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
        {!current&&<button onClick={()=>configure(port.consumer)}>{t("查看接线")}</button>}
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
      {children}
      <section className="settings-section">
        <h3><Palette size={18}/>{t("个性化")}</h3>
        <div className="lc-preference"><strong>{t("界面语言")}</strong><LanguageChoice/></div>
        {r.enabled.includes("ui.custom")?<><div className="lc-preference"><strong>{t("文字大小")}</strong>
          <div className="lc-switch" role="group" aria-label={t("文字大小")}>
            {(["normal","large"] as const).map((s,i)=><button key={s} aria-pressed={size===s} onClick={()=>resize(s)}>{t(["标准","大"][i])}</button>)}
          </div></div>
          <details className="lc-subtool"><summary>{t("客户端皮肤")}</summary><SkinView embedded persist={saveDeviceSkin} onBack={()=>{}}/></details>
        </>:<button className="lc-configure" onClick={()=>configure("ui.custom")}>{t("恢复排版方案")}</button>}
        {provider("baseUI",t("画布工作栏"))}
        <label className="lc-choice"><input type="checkbox" checked={r.hideOffline} disabled={disabled}
          onChange={e=>visibility(e.currentTarget.checked)}/>{t("离线时隐藏不可用的模块")}</label>
      </section>
      <section className="settings-section">
        <h3><Sparkles size={18}/>{t("模型与解词")}</h3>
        {provider("model",t("解词模型"))}
        <p>{!r.enabled.includes("ai.explain")?t("解词已暂停，可在进阶设置中查看。"):
          r.report.bound.model?.[0]==="ai.personal"?t("发送前会显示服务地址和你勾选的内容。"):
          r.report.bound.model?.[0]==="ai.hosted"?t("每次生成前需确认发送的词句和上下文。"):
          mobileModel(r.report.bound.model?.[0]??"")?t("本机模型需要另行安装。手机本地版未附带模型，文字和画布编辑不受影响。"):t("使用本机模型时，词句和上下文留在这台设备上。")}</p>
        {category===0&&<ModelAccess state={personal} disabled={disabled} selected={r.report.bound.model?.[0]==="ai.personal"}/>}
        <button className="lc-configure" disabled={disabled} onClick={()=>configure("ai.explain")}>{t("配置解词模块")} <ArrowRight size={15}/></button>
      </section>
      <section className="settings-section">
        <h3><Blocks size={18}/>{t("模块管理")}</h3>
        <p>{t("在进阶设置中开关常用模块，或进入构建空间调整模块之间的连接。")}</p>
        <div className="lc-buttons">
          <button className="lc-primary" disabled={disabled} onClick={()=>configure("all")}>{t("进入构建空间")}</button>
          <button disabled={disabled} onClick={()=>{
            select(1);document.getElementById("settings-tab-advanced")?.focus();
          }}>{t("调整模块")}</button>
        </div>
      </section>
    </>)}
    {panel(1,<>
      <section className="settings-section">
        <h3><Network size={18}/>{t("画布与联图")}</h3>
        <label className="lc-choice"><input type="checkbox" checked={reverse}
          onChange={e=>setChildToParentArrows(e.currentTarget.checked)}/>{t("关系箭头由子指向父")}</label>
        <p>{t("只改变箭头的显示方向，文件中的关系保持不变。")}</p>
      </section>
      <section className="settings-section">
        <h3><SlidersHorizontal size={18}/>{t("模块设置")}</h3>
        <p>{t("这台设备上的空间共用模块设置。更改前可以查看影响范围。")}</p>
        <label className="lc-module-search"><Search size={16}/><input type="search" value={query}
          aria-label={t("搜索设置中的模块")} placeholder={t("搜索模块名称或功能")} onChange={e=>search(e.target.value)}/></label>
        {!matches.length&&<p role="status">{t("没有匹配的模块")}</p>}
        {scopes.map(scope=><section key={scope} aria-label={scope}>
          <h4>{t(scope)}</h4>
          {matches.filter(m=>m.scope===scope).map(m=>{
            const on=r.device.installed[m.id];
            return <div key={m.id} className="lc-module-setting">
              <div><strong>{t(m.name)}</strong> <small>{phase(r,m.id)}</small><p>{t(m.task)}</p></div>
              <button className="lc-configure" disabled={disabled} aria-label={t("配置{0}",t(m.name))} onClick={()=>configure(m.id)}>{t("配置")}</button>
              {on===undefined?<button disabled={disabled} onClick={()=>change.edit({op:"install",id:m.id})}>{t("加入")}</button>:
                <button role="switch" aria-checked={on} aria-label={t(m.name)} disabled={disabled}
                  onClick={()=>change.edit({op:on?"disable":"enable",id:m.id})}/>}
            </div>;
          })}
        </section>)}
      </section>
    </>)}
    {panel(2,<>
      <section className="settings-section">
        <h3><Monitor size={18}/>{t("Co-Growth 本地版")}</h3>
        <div className="lc-preference"><strong>{t("当前版本")}</strong><span>{r.appVersion}</span></div>
        <div className="lc-preference"><strong>{t("已启用模块")}</strong><span>{r.enabled.length} {t("个")}</span></div>
      </section>
      <section className="settings-section">
        <h3><Database size={18}/>{t("本机存储")}</h3>
        <p>{t("当前空间为「{0}」。卡片、联图和画布保存在本机资料库。",spaceName)}</p>
        <p>{t("图文档记录和缩略图只保存在这台设备上。")}</p>
      </section>
    </>)}
    {change.review}
  </>;
}
