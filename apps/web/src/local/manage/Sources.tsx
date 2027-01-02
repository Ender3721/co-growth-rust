import {useState} from "react";
import {X} from "lucide-react";
import {
  customSearchListSchema,questionEntries,sourceSettingsSchema,webSearchProvidersSchema,
  type CustomSearchItem,type QuestionEntry,type SourceItem,type SourceSettings
} from "@co-growth/contracts/question-sources";
import {preferenceEdit,preferenceFieldsSchema,settingsResponseSchema,type PreferenceFields,type SettingsResponse} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Templates} from "./Preferences";
import {Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit} from "./service";
import {SearchMaterials} from "./PickCard";
import SearchApis from "./SearchApis";

const entries:Record<QuestionEntry,string>={
  explain:"画布解释",follow_up:"追问",standalone:"独立提问",conversation:"画布对话",guide:"学习引导",
  card:"卡片提问",knowledge:"知我问答",interview:"对话建卡",study:"学习复习"
};
const names={tavily:"Tavily",zhihu:"知乎",zhihu_global:"知乎全网"};
function toggle<T>(list:T[],item:T){return list.includes(item)?list.filter(v=>v!==item):[...list,item];}

export default function Sources(){
  const [entry,select]=useState<QuestionEntry>("explain"),[apis,manage]=useState(false);
  const read=useRemote<unknown>(apis?null:{action:"sources",id:entry});
  const hasPrompts=entry==="explain"||entry==="follow_up";
  const prompts=useRemote<unknown>(!apis&&hasPrompts?"preferences":null);
  const settingsFields=settingsResponseSchema.safeParse(prompts.data).data;
  const custom=useRemote<unknown>("customApis");
  const list=customSearchListSchema.safeParse(custom.data).data?.items;
  const settings=sourceSettingsSchema.safeParse(read.data).data;
  if(apis)return <SearchApis list={list} status={<Status {...custom}/>} reload={custom.reload} close={()=>{manage(false);read.reload();}}/>;
  return <>
    <Status {...read}/>
    {hasPrompts&&<Status {...prompts}/>}
    {!read.busy&&(!hasPrompts||!prompts.busy)&&settings?<Editor key={entry} initial={settings} entry={entry}
      select={id=>{if(hasPrompts&&(id==="explain"||id==="follow_up"))prompts.reload();select(id);}}
      custom={list||[]} fields={hasPrompts?settingsFields:undefined}
      reload={()=>{read.reload();if(hasPrompts)prompts.reload();}} manage={()=>manage(true)}/>
      :!read.busy&&!read.error&&!settings&&<p role="alert">{t("无法读取设置，请重试。")}</p>}
    <Status {...custom}/>
  </>;
}
function Editor({entry,select,initial,custom,manage,reload,fields}:{
  entry:QuestionEntry;select:(id:QuestionEntry)=>void;initial:SourceSettings;custom:CustomSearchItem[];
  manage:()=>void;reload:()=>void;fields?:SettingsResponse;
}){
  const [previous,remember]=useState(initial),[value,set]=useState(initial);
  const remote=useRemote<unknown>("providers"),submit=useSubmit(),m=useManager();
  const sources=webSearchProvidersSchema.safeParse(remote.data).data?.providers;
  const [titles,name]=useState<Record<string,string>>({});
  const [saved,record]=useState<PreferenceFields>(()=>fields?{
    explain_prompt_overrides:fields.explain_prompt_overrides||{},explain_custom_prompt:fields.explain_custom_prompt||"",context_mode:fields.context_mode
  }:{});
  const [draft,write]=useState(saved);
  function patch(update:PreferenceFields){write({...draft,...update});submit.clear();}
  const sourcesChanged=JSON.stringify(previous)!==JSON.stringify(value);
  const dirty=sourcesChanged||JSON.stringify(saved)!==JSON.stringify(draft);
  const promptValid=preferenceFieldsSchema.safeParse(draft).success;
  useDraft(dirty);
  const change=(patch:Partial<SourceSettings>)=>{set({...value,...patch});submit.clear();};
  const providers=value.web_providers??[value.web_provider],ids=value.custom_api_ids??[];
  const manual=value.library==="manual";
  const invalid=manual&&!value.card_ids.length&&!value.pack_ids.length;
  const keyOf=(kind:SourceItem["kind"])=>kind==="pack"?"pack_ids":"card_ids";
  const choose=(item:SourceItem)=>{
    const key=keyOf(item.kind);
    if(!value[key].includes(item.id)&&value[key].length>=(key==="card_ids"?100:30))return;
    name(old=>({...old,[item.id]:item.title}));change({[key]:toggle(value[key],item.id)});
  };
  const discard=()=>!dirty||window.confirm(t("放弃未保存的修改？"));
  const save=()=>submit.run(async call=>{
    const prompts=preferenceEdit(saved,draft);
    if(sourcesChanged){
      const body={expected:previous,settings:value};
      const updated=sourceSettingsSchema.parse(await call({action:"writeSources",id:entry,body}));
      set(updated);remember(updated);m.refresh();
    }
    if(prompts){
      try{
        const updated=preferenceFieldsSchema.parse(await call({action:"writePreferences",body:prompts}));
        if(JSON.stringify(updated)!==JSON.stringify(prompts.after))throw Error(t("保存回执不匹配，请重新读取。"));
        record({...saved,...updated});write({...saved,...updated});m.refresh();
      }catch(error){
        if(sourcesChanged)throw Error(t("资料已保存，提示词或通用偏好未保存。{0}",error instanceof Error?error.message:""));
        throw error;
      }
    }
    return t("已保存当前入口的设置");
  });
  return <>
    <div className="mg-row">
      <label className="mg-grow">{t("提问入口")}<select value={entry} disabled={submit.busy}
        onChange={e=>{if(discard())select(e.target.value as QuestionEntry);}}>
        {questionEntries.map(v=><option key={v} value={v}>{t(entries[v])}</option>)}
      </select></label>
    </div>
    <section className="mg-card">
      <div className="mg-grid">
        <label>{t("联网搜索")}<select value={value.web} disabled={submit.busy} onChange={e=>change({web:e.target.value as SourceSettings["web"]})}>
          <option value="off">{t("关闭")}</option><option value="auto">{t("按需搜索")}</option><option value="always">{t("每次搜索")}</option>
        </select></label>
        <label>{t("个人背景卡")}<select value={value.profile_mode} disabled={submit.busy} onChange={e=>change({profile_mode:e.target.value as SourceSettings["profile_mode"]})}>
          <option value="off">{t("关闭")}</option><option value="manual">{t("手动指定")}</option><option value="smart">{t("智能选择")}</option>
        </select></label>
      </div>
      {value.web!=="off"&&<>
        <h3>{t("搜索服务")}</h3>
        <Status {...remote}/>
        <div className="mg-row">{sources?.map(p=><label className="mg-check" key={p.id}><input type="checkbox"
          disabled={submit.busy||(!p.configured&&!providers.includes(p.id))} checked={providers.includes(p.id)}
          onChange={()=>{const chosen=toggle(providers,p.id);change({web_providers:chosen,web_provider:chosen[0]??value.web_provider});}}/>
          {t(names[p.id])}{!p.configured&&t("（未配置）")}</label>)}</div>
        {custom.map(p=><label className="mg-check" key={p.id}><input type="checkbox" checked={ids.includes(p.id)}
          disabled={submit.busy||(!ids.includes(p.id)&&ids.length>=5)} onChange={()=>change({custom_api_ids:toggle(ids,p.id)})}/>
          {p.config.name} · {new URL(p.config.endpoint).hostname}</label>)}
        <p className="mg-note">{t("联网时，选中的搜索服务会收到检索词。每个入口最多选择 5 个自定义服务。")}</p>
      </>}
      {ids.filter(id=>!custom.some(p=>p.id===id)).map(id=><button type="button" key={id} onClick={()=>change({custom_api_ids:toggle(ids,id)})}>{t("移除不可用的服务")} · {id.slice(0,8)} <X size={14}/></button>)}
      <div><button disabled={submit.busy} onClick={()=>{if(discard())manage();}}>{t("管理自定义搜索 API")}</button></div>
    </section>
    <section className="mg-card">
      <label>{t("个人知识库")}<select value={value.library} disabled={submit.busy} onChange={e=>change({library:e.target.value as SourceSettings["library"]})}>
        <option value="off">{t("不使用")}</option><option value="auto">{t("自动匹配")}</option><option value="manual">{t("指定卡片或卡包")}</option>
      </select></label>
      {manual&&<>
        <div className="mg-row"><b>{t("卡片")} {value.card_ids.length}/100 · {t("卡包")} {value.pack_ids.length}/30</b>
          {(["card","pack"]as const).map(kind=>value[keyOf(kind)].map(id=><button key={kind+id} onClick={()=>choose({kind,id,title:titles[id]})} disabled={submit.busy}>
            {titles[id]||t(kind==="pack"?"卡包":"卡片")+" · "+id.slice(0,8)} <X size={14}/></button>))}</div>
        <SearchMaterials disabled={submit.busy} selected={item=>value[keyOf(item.kind)].includes(item.id)} choose={choose}
          onItems={items=>name(old=>({...old,...Object.fromEntries(items.map(item=>[item.id,item.title]))}))}/>
        {invalid&&<p className="mg-note">{t("请至少选择一张卡片或一个卡包。")}</p>}
      </>}
    </section>
    {entry==="explain"||entry==="follow_up"?fields?<section className="mg-card">
      <Templates entry={entry} disabled={submit.busy} overrides={draft.explain_prompt_overrides||{}}
        change={explain_prompt_overrides=>patch({explain_prompt_overrides})}/>
      <label>{t("共同补充要求")}<textarea rows={4} disabled={submit.busy} maxLength={4000}
        value={draft.explain_custom_prompt} onChange={e=>patch({explain_custom_prompt:e.target.value})}/></label>
      <p className="mg-note">{t("用于划词解释和后续追问")}</p>
      <label>{t("账号默认个人背景")}<select value={draft.context_mode} disabled={submit.busy}
        onChange={e=>patch({context_mode:e.target.value as SettingsResponse["context_mode"]})}>
        <option value="off">{t("不使用")}</option><option value="manual">{t("手动选择")}</option><option value="smart">{t("智能选择")}</option>
      </select></label>
      {!promptValid&&<p role="alert">{t("请检查模板内容与总字数。")}</p>}
    </section>:<p role="alert">{t("未能读取提示词。可先保存资料设置，再重新读取。")}</p>
      :<p className="mg-note">{t("此入口使用内置提示词。可自定义提示词的入口为画布解释和追问。")}</p>}
    <div className="mg-sticky mg-between">
      <Status {...submit}/>
      <div className="mg-row">
        <button disabled={submit.busy} onClick={()=>{if(discard())reload();}}>{t("重新读取")}</button>
        <button className="mg-primary" disabled={submit.busy||invalid||!promptValid||!dirty} onClick={save}>{t("保存当前入口")}</button>
      </div>
    </div>
  </>;
}
