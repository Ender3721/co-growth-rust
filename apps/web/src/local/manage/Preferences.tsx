import {useState} from "react";
import {RotateCcw,Save} from "lucide-react";
import {collaborationScheduleSchema,defaultCollaborationSchedule,preferenceEdit,preferenceFieldsSchema,
  promptTemplateRows,promptTemplateText,settingsResponseSchema,type PreferenceFields,type PromptOverrides,type SettingsResponse} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Status,Tabs,useDraft} from "./controls";
import {useManager,useRemote,useSubmit,type Location} from "./service";

type Models={models:{id:string;label:string}[]};
const scenes={explain:"首次划词解释",follow_up:"后续追问"};
export function Templates({overrides,change,disabled,entry}:{overrides:PromptOverrides;change:(next:PromptOverrides)=>void;disabled:boolean;entry?:keyof typeof scenes}){
  const [selected,select]=useState<keyof typeof scenes>("explain");
  const scene=entry||selected;
  const rows=promptTemplateRows.filter(r=>r.scene===scene);
  const resetKeys=entry?rows.map(r=>r.key):Object.keys(overrides);
  const count=Object.values(overrides).reduce((sum,line)=>sum+line.length,0);
  function restore(key:string){const next={...overrides};delete next[key];change(next);}
  return <section className="mg-stack">
    <div className="mg-between"><h3>{t("提示词自定义")}</h3>
      <small className={count>24000?"mg-danger":""}>{t("已自定义 {0} 项",Object.keys(overrides).length)} · {count} / 24000</small>
    </div>
    {!entry&&<Tabs labels={scenes} value={scene} change={select}/>}
    {rows.map(row=>{
      const edited=Object.prototype.hasOwnProperty.call(overrides,row.key),value=promptTemplateText(overrides,row.key);
      return <details key={row.key} className="mg-entry">
        <summary>{t(row.label)} {edited&&<small> · {t("已修改")}</small>}</summary>
        <div className="mg-stack">
          <textarea aria-label={t(row.label)} value={value} rows={Math.max(3,Math.min(10,Math.ceil(value.length/55)))}
            disabled={disabled} maxLength={4000} onChange={e=>{
              if(e.target.value===row.default)restore(row.key);else change({...overrides,[row.key]:e.target.value});
            }}/>
          <div className="mg-between"><small>{t(row.group)} · {value.length} / 4000</small>
            <button type="button" disabled={!edited||disabled} onClick={()=>restore(row.key)}>{t("恢复默认")}</button>
          </div>
        </div>
      </details>;
    })}
    <div><button type="button" disabled={disabled||!resetKeys.some(key=>key in overrides)} onClick={()=>{
      if(!confirm(t(entry?"恢复当前入口模板？保存到账号后生效。":"恢复全部模板？保存到账号后生效。")))return;
      const next={...overrides};
      for(const key of resetKeys)delete next[key];
      change(next);
    }}><RotateCcw size={14}/>{t(entry?"恢复当前入口模板":"恢复全部模板")}</button></div>
  </section>;
}

function selectFields(raw:SettingsResponse,schedule:boolean):PreferenceFields{
  return schedule?{
    collaboration_memory:raw.collaboration_memory??true,
    collaboration_schedule:raw.collaboration_schedule??defaultCollaborationSchedule
  }:{
    preferred_model:raw.preferred_model,context_mode:raw.context_mode,
    explain_custom_prompt:raw.explain_custom_prompt??"",explain_prompt_overrides:raw.explain_prompt_overrides??{}
  };
}
function Form({initial,schedule}:{initial:SettingsResponse;schedule:boolean}){
  const [saved,record]=useState(()=>selectFields(initial,schedule)),[draft,write]=useState(saved);
  const models=useRemote<Models>(schedule?null:"models"),submit=useSubmit(),manager=useManager();
  const [minutes,setMinutes]=useState(String(draft.collaboration_schedule?.idle_minutes??10));
  const [count,setCount]=useState(String(draft.collaboration_schedule?.min_questions??6));
  const interval=collaborationScheduleSchema.safeParse({idle_minutes:Number(minutes),min_questions:Number(count)});
  const edited=schedule?{...draft,collaboration_schedule:interval.data}:draft;
  const valid=(!schedule||interval.success)&&preferenceFieldsSchema.safeParse(edited).success;
  const changed=JSON.stringify(edited)!==JSON.stringify(saved);
  useDraft(changed);
  function patch(update:PreferenceFields){write({...draft,...update});submit.clear();}
  function load(newValue:PreferenceFields){
    record(newValue);write(newValue);
    if(newValue.collaboration_schedule){
      setMinutes(String(newValue.collaboration_schedule.idle_minutes));setCount(String(newValue.collaboration_schedule.min_questions));
    }
  }
  const disabled=submit.busy;
  function save(){
    if(!valid||disabled)return;
    void submit.run(async call=>{
      const patch=preferenceEdit(saved,edited);
      if(!patch){load(saved);return t("没有需要保存的修改。");}
      const ack=preferenceFieldsSchema.parse(await call({action:"writePreferences",body:patch}));
      if(JSON.stringify(ack)!==JSON.stringify(patch.after))throw Error(t("保存回执不匹配，请重新读取。"));
      load({...saved,...ack});manager.refresh();return t("已保存到账号");
    });
  }
  return <form className="mg-stack" onSubmit={e=>{e.preventDefault();save();}}>
    {schedule?<section className="mg-card">
      <label className="mg-check"><input type="checkbox" checked={!!draft.collaboration_memory} disabled={disabled}
        onChange={e=>patch({collaboration_memory:e.target.checked})}/>{t("自动积累协作记录")}</label>
      <div className="mg-grid">
        <label>{t("空闲时间（分钟）")}<input type="number" min={1} max={1440} required disabled={disabled} value={minutes} onChange={e=>{setMinutes(e.target.value);submit.clear();}}/></label>
        <label>{t("至少未总结提问数")}<input type="number" min={1} max={30} required disabled={disabled} value={count} onChange={e=>{setCount(e.target.value);submit.clear();}}/></label>
      </div>
      <p className="mg-note">{!interval.success?t("空闲时间为 1 到 1440 分钟，提问数为 1 到 30 的整数。"):!draft.collaboration_memory?t("已关闭自动积累，已有记录保留。"):
        t("每幅画布单独计数。空闲满 {0} 分钟且至少有 {1} 次未总结的提问时，才会生成记录。",minutes,count)}</p>
      <div><button type="button" disabled={disabled} onClick={()=>{setMinutes(String(defaultCollaborationSchedule.idle_minutes));setCount(String(defaultCollaborationSchedule.min_questions));submit.clear();}}>{t("恢复默认门槛")}</button></div>
    </section>:<>
      <section className="mg-card">
        <Status {...models}/>
        <div className="mg-grid">
          <label>{t("账号默认模型")}<select value={draft.preferred_model} disabled={disabled||!models.data} onChange={e=>patch({preferred_model:e.target.value})}>
            {!models.data?.models.some(m=>m.id===draft.preferred_model)&&<option value={draft.preferred_model}>{draft.preferred_model}</option>}
            {models.data?.models.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
          </select></label>
          <label>{t("个人背景")}<select value={draft.context_mode} disabled={disabled} onChange={e=>patch({context_mode:e.target.value as SettingsResponse["context_mode"]})}>
            <option value="off">{t("不使用")}</option><option value="manual">{t("手动选择")}</option><option value="smart">{t("智能选择")}</option>
          </select></label>
        </div>
        <label>{t("自定义要求")}<textarea rows={4} disabled={disabled} maxLength={4000} value={draft.explain_custom_prompt} onChange={e=>patch({explain_custom_prompt:e.target.value})}/></label>
        <small>{t("这里设置账号默认值。单次提问的选择只影响当次回答。")}</small>
      </section>
      <Templates overrides={draft.explain_prompt_overrides||{}} disabled={disabled} change={next=>patch({explain_prompt_overrides:next})}/>
    </>}
    <div className="mg-sticky mg-stack">
      <Status {...submit}/>
      <div className="mg-between">
        <button type="button" disabled={disabled} onClick={()=>{
          if(changed&&!confirm(t("重新读取将放弃本页修改，继续吗？")))return;
          void submit.run(async call=>{load(selectFields(settingsResponseSchema.parse(await call({action:"preferences"})),schedule));return t("已读取最新设置");});
        }}>{t("重新读取")}</button>
        <button type="submit" className="mg-primary" disabled={!changed||disabled||!valid}><Save size={15}/>{t("保存到账号")}</button>
      </div>
    </div>
  </form>;
}
export default function Preferences({route}:{route:Location}){
  const settings=useRemote<unknown>("preferences"),parsed=settingsResponseSchema.safeParse(settings.data);
  return <>
    <Status {...settings}/>
    {parsed.success?<Form initial={parsed.data} schedule={route.page==="schedule"}/>:settings.data!=null&&<p role="alert">{t("设置内容不完整，暂时不能保存。")}</p>}
  </>;
}
