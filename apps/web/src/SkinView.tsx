import { useEffect, useState } from "react";
import { ArrowLeft, Check, RotateCcw, Save } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import { applySkin, DEFAULT_SKIN, GRAPHITE_SKIN, getSavedSkin, normalizeSkin, saveSkin, type Skin } from "./skin";
const presets: Array<{name:string;skin:Skin}> = [
  { name:"经典绿（默认）", skin:DEFAULT_SKIN },
  { name:"黑灰", skin:GRAPHITE_SKIN },
  { name:"深色模式", skin:{...DEFAULT_SKIN,enabled:true,accent:"#7baaff",background:"#111722",paper:"#1c2533",radius:10} },
  { name:"明亮蓝", skin:{...DEFAULT_SKIN,enabled:true,accent:"#2475eb",background:"#f3f7ff",paper:"#ffffff",radius:10} },
  { name:"暖纸色", skin:{...DEFAULT_SKIN,enabled:true,accent:"#975a32",background:"#f5f0e7",paper:"#fffdf8",font:"serif",radius:4} },
  { name:"淡紫色", skin:{...DEFAULT_SKIN,enabled:true,accent:"#7854bd",background:"#f6f3fb",paper:"#ffffff",radius:12} }
];
type Props={onBack:()=>void;embedded?:boolean;persist?:(draft:Skin,baseline:Skin)=>Promise<boolean>};
export function SkinView({onBack,embedded=false,persist}:Props) {
  useUiLanguage();
  const [draft,setDraft]=useState(getSavedSkin), [baseline,setBaseline]=useState(getSavedSkin), [status,setStatus]=useState("");
  const dirty = JSON.stringify(draft)!==JSON.stringify(baseline);
  const saving=status==="saving";
  useEffect(()=>{applySkin(draft);},[draft,saving]);
  useEffect(()=>()=>applySkin(getSavedSkin()),[]);
  const change=(patch:Partial<Skin>)=>{setDraft(s=>normalizeSkin({...s,...patch,enabled:true}));setStatus("");};
  const save=async()=>{
    if(saving||!dirty)return;
    setStatus("saving");
    try{
      let accepted=true;
      if(persist)accepted=await persist(draft,baseline);
      else saveSkin(draft);
      setBaseline(getSavedSkin());
      setStatus(accepted?"saved":"conflict");
    }catch{setStatus("error");}
  };
  const message=()=>{
    switch(status){
      case "saving":return t("正在保存外观…");
      case "saved":return embedded?t("皮肤已保存，仅在当前客户端生效。"):t("皮肤已保存到当前浏览器。");
      case "conflict":return t("其他窗口已更新外观。撤销预览可查看新设置，也可再次保存当前预览。");
      case "error":return embedded?t("外观尚未保存。预览已保留，请稍后重试。"):t("浏览器无法保存设置，请允许本地存储后重试。");
      default:return dirty?t("预览中，尚未保存"):t("当前已保存的外观");
    }
  };
  return <section className="skin-view" aria-label={embedded?t("客户端皮肤"):undefined} aria-labelledby={embedded?undefined:"skin-title"}>
    {!embedded && <header><div><button className="secondary-button" onClick={onBack}><ArrowLeft size={16}/>{t("其他功能")}</button><h1 id="skin-title">{t("客户端皮肤")}</h1></div></header>}
    <div className="skin-toolbar">
      <div className="skin-actions">
        <button className="primary-button inline" onClick={save} disabled={saving||!dirty}><Save size={16}/>{t("保存皮肤")}</button>
        <button className="secondary-button" onClick={()=>{const latest=getSavedSkin();setDraft(latest);setBaseline(latest);setStatus("");}} disabled={saving||!dirty}>{t("撤销预览")}</button>
        <button className="secondary-button" onClick={()=>{setDraft({...DEFAULT_SKIN});setStatus("");}} disabled={saving}><RotateCcw size={16}/>{t("恢复默认外观")}</button>
      </div>
      <p className="skin-status" role="status">{message()}</p>
    </div>
    <div className="skin-layout" inert={saving}><div className="skin-controls">
      <section className="skin-panel"><h2>{t("从一套配色开始")}</h2><div className="skin-presets">{presets.map(p=><button key={p.name} className="skin-preset" onClick={()=>{setDraft({...p.skin});setStatus("");}} aria-pressed={JSON.stringify(draft)===JSON.stringify(p.skin)}><span className="skin-swatches">{[p.skin.accent,p.skin.background,p.skin.paper].map((c,i)=><i key={i} style={{background:c}}/>)}</span>{t(p.name)}</button>)}</div></section>
      <section className="skin-panel"><h2>{t("细调外观")}</h2><div className="skin-fields">{([ ["accent",t("主题色")], ["background",t("页面背景")], ["paper",t("面板颜色")]] as const).map(([key,label])=><label key={key}><span>{label}</span><span className="skin-color"><input aria-label={label} type="color" value={draft[key]} onChange={e=>change({[key]:e.target.value})}/><code>{draft[key].toUpperCase()}</code></span></label>)}
        <label><span>{t("字体")}</span><select aria-label={t("字体")} value={draft.font} onChange={e=>change({font:e.target.value as Skin["font"]})}><option value="system">{t("系统默认")}</option><option value="sans">{t("简洁无衬线")}</option><option value="serif">{t("阅读衬线")}</option></select></label>
        <label><span>{t("圆角")}</span><span className="skin-range"><input aria-label={t("圆角")} type="range" min="0" max="18" value={draft.radius} onChange={e=>change({radius:Number(e.target.value)})}/><output>{draft.radius}px</output></span></label></div></section>
      <p className="skin-note">{embedded?t("离开页面会撤销未保存的预览。外观设置仅在当前客户端生效，不会修改卡片内容。"):t("离开页面会撤销未保存的预览。设置仅保存在此浏览器，不会修改卡片内容或其他设备。")}</p>
    </div><section className="skin-panel skin-preview"><h2>{t("外观样本")}</h2><p>{t("左侧导航和整个工作台也会一起预览。")}</p><div className="skin-sample"><div className="skin-sample-nav"><strong>Co-Growth</strong><span className="skin-selected">{t("画布")}</span><span>{t("卡片")}</span></div><div className="skin-sample-content"><small>{t("我的空间")}</small><h3>{t("把想法慢慢整理清楚")}</h3><p>{t("读一点，记一点，让零散的信息连成自己的理解。")}</p><article><strong>{t("阅读笔记")}</strong><p>{t("主题色用于操作和选中状态，面板与背景保持层次。")}</p><span className="skin-sample-tag">{t("知识")}</span></article><span className="skin-sample-action"><Check size={15}/>{t("保存卡片")}</span></div></div></section></div>
  </section>;
}
