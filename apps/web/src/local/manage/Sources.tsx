import {useState} from "react";
import {X} from "lucide-react";
import {
  customSearchListSchema,questionEntries,sourceSettingsSchema,webSearchProvidersSchema,
  type CustomSearchItem,type QuestionEntry,type SourceItem,type SourceSettings
} from "@co-growth/contracts/question-sources";
import {t} from "../../i18n";
import {Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit} from "./service";
import {SearchMaterials} from "./PickCard";
import SearchApis from "./SearchApis";

const entries:Record<QuestionEntry,string>={
  explain:"画布解释",follow_up:"追问",standalone:"独立提问",conversation:"画布对话",guide:"学习引导",
  card:"卡片提问",knowledge:"知识问答",interview:"对话建卡",study:"学习复习"
};
const names={tavily:"Tavily",zhihu:"知乎",zhihu_global:"知乎全网"};
function toggle<T>(list:T[],item:T){return list.includes(item)?list.filter(v=>v!==item):[...list,item];}

export default function Sources(){
  const [entry,select]=useState<QuestionEntry>("knowledge"),[apis,manage]=useState(false);
  const read=useRemote<unknown>(apis?null:{action:"sources",id:entry});
  const custom=useRemote<unknown>("customApis");
  const list=customSearchListSchema.safeParse(custom.data).data?.items;
  const settings=sourceSettingsSchema.safeParse(read.data).data;
  if(apis)return <SearchApis list={list} status={<Status {...custom}/>} reload={custom.reload} close={()=>{manage(false);read.reload();}}/>;
  return <>
    <Status {...read}/>
    {!read.busy&&settings?<Editor key={entry} initial={settings} entry={entry} select={select} custom={list||[]}
      reload={read.reload} manage={()=>manage(true)}/>:!read.busy&&!read.error&&<p role="alert">{t("无法读取设置，请重试。")}</p>}
    <Status {...custom}/>
  </>;
}
function Editor({entry,select,initial,custom,manage,reload}:{
  entry:QuestionEntry;select:(id:QuestionEntry)=>void;initial:SourceSettings;custom:CustomSearchItem[];
  manage:()=>void;reload:()=>void;
}){
  const [previous,remember]=useState(initial),[value,set]=useState(initial);
  const remote=useRemote<unknown>("providers"),submit=useSubmit(),m=useManager();
  const sources=webSearchProvidersSchema.safeParse(remote.data).data?.providers;
  const [titles,name]=useState<Record<string,string>>({});
  const dirty=JSON.stringify(previous)!==JSON.stringify(value);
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
    const body={expected:previous,settings:value};
    const updated=sourceSettingsSchema.parse(await call({action:"writeSources",id:entry,body}));
    set(updated);remember(updated);m.refresh();return t("已保存当前入口的设置");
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
    <div className="mg-sticky mg-between">
      <Status {...submit}/>
      <div className="mg-row">
        <button disabled={submit.busy} onClick={()=>{if(discard())reload();}}>{t("重新读取")}</button>
        <button className="mg-primary" disabled={submit.busy||invalid||!dirty} onClick={save}>{t("保存当前入口")}</button>
      </div>
    </div>
  </>;
}
