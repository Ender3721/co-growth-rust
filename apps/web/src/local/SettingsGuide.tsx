import {useEffect,useRef,useState} from "react";
import {BookOpen,ChevronLeft,ChevronRight} from "lucide-react";
import {t} from "../i18n";

const steps=[
  {name:"新建画布",text:"在「我的画布」新建一幅画布，双击空白处写下第一张卡片。",target:"canvases",requires:"canvas.library"},
  {name:"把笔记拆成卡片",text:"打开「文本分点」，粘贴一段带换行的笔记，先预览拆分结果，再决定是否建卡。",target:"tools"},
  {name:"安排一次复习",text:"在卡片库勾选学习，再到「交互学习」开始阅读。",target:"study",requires:"study.session"},
  {name:"接入自己的模型",text:"添加模型服务地址和密钥后，选择账号默认模型。只在本机使用的密钥可以单独配置。",target:"models"},
  {name:"设置提问资料",text:"选择「画布解释」或「追问」，检查要使用的资料和提示词，保存当前入口。",target:"sources"},
  {name:"控制追问范围",text:"开启向前读取多轮问答，下次追问时可以先编辑要发送的引文。",target:"advanced"}
] as const;
type Destination=typeof steps[number]["target"];
export type GuideTarget=Extract<Destination,"tools"|"canvases"|"study">;
export type GuideSection=Exclude<Destination,GuideTarget>;

export function SettingsGuide({enabled,resume,open,configure,focus}:{
  enabled:string[];resume?:number;
  open:(target:GuideTarget,step:number)=>void;
  configure:(module:string)=>void;focus:(section:GuideSection)=>void;
}){
  const [step,select]=useState(resume);
  const selected=step===undefined?undefined:steps[step];
  const start=step!==undefined&&step>=3?3:0;
  const card=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(step===undefined)return;
    card.current?.focus({preventScroll:true});
    card.current?.scrollIntoView({block:"nearest"});
  },[step]);
  const missing=selected&&"requires" in selected&&!enabled.includes(selected.requires)?selected.requires:undefined;
  return <section className="settings-section">
    <h3><BookOpen size={18}/>{t("新手指引")}</h3>
    <div className="lc-buttons">
      <button type="button" aria-pressed={!!selected&&start===0} onClick={()=>select(0)}>{t("重新查看新手指引")}</button>
      <button type="button" aria-pressed={!!selected&&start===3} onClick={()=>select(3)}>{t("进阶功能指引")}</button>
    </div>
    {selected&&step!==undefined&&<div className="lc-guide" ref={card} tabIndex={-1}>
      <div className="lc-buttons" role="group" aria-label={t("选择步骤")}>
        {steps.slice(start,start+3).map((item,index)=><button type="button" key={item.name} aria-pressed={index+start===step}
          onClick={()=>select(index+start)}>{index+1}. {t(item.name)}</button>)}
      </div>
      <p aria-live="polite">{t(selected.text)}</p>
      <div className="lc-buttons">
        <button type="button" disabled={step===start} onClick={()=>select(step-1)}><ChevronLeft size={14}/>{t("上一步")}</button>
        <button type="button" className="lc-primary" onClick={()=>{
          if(missing)return configure(missing);
          const target=selected.target;
          if(target==="models"||target==="advanced"||target==="sources")focus(target);
          else open(target,step);
        }}>{t(missing?"在构建空间恢复":"立即试用")}</button>
        <button type="button" onClick={()=>select(step===start+2?undefined:step+1)}>{t(step===start+2?"完成指引":"下一步")}<ChevronRight size={14}/></button>
        {step!==start+2&&<button type="button" onClick={()=>select(undefined)}>{t("收起指引")}</button>}
      </div>
    </div>}
  </section>;
}
