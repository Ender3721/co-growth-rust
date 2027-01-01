import {useState,type ReactNode} from "react";
import {customSearchWriteSchema,type CustomSearchConfig,type CustomSearchItem} from "@co-growth/contracts/question-sources";
import {t} from "../../i18n";
import {Confirm,Status,useDraft} from "./controls";
import {useSubmit} from "./service";

export default function SearchApis({list,reload,close,status}:{
  list?:CustomSearchItem[];reload:()=>void;close:()=>void;status:ReactNode;
}){
  const [edit,select]=useState<CustomSearchItem|"new"|null>(null),[remove,ask]=useState<CustomSearchItem>();
  const submit=useSubmit();
  if(edit)return <Editor initial={edit==="new"?undefined:edit} close={()=>select(null)} done={()=>{select(null);reload();}}/>;
  return <>
    <div className="mg-between">
      <button onClick={close}>{t("返回入口设置")}</button>
      <button className="mg-primary" disabled={!list||list.length>=10} onClick={()=>{submit.clear();select("new");}}>{t("新增搜索 API")}</button>
    </div>
    <p className="mg-note">{t("保存后请回到对应入口，勾选要使用的搜索服务。")}</p>
    {status}<Status {...submit}/>
    {list?.map(item=><section key={item.id} className="mg-card">
      <h3>{item.config.name}</h3>
      <div className="mg-between">
        <span>{item.config.method} {new URL(item.config.endpoint).hostname} · {t(item.has_api_key?"已配置密钥":"未配置密钥")}</span>
        <div className="mg-row">
          <button onClick={()=>select(item)}>{t("编辑")}</button>
          <button className="mg-danger" onClick={()=>ask(item)}>{t("删除")}</button>
        </div>
      </div>
    </section>)}
    {remove&&<Confirm title={t("删除搜索 API")} action="删除" close={()=>ask(undefined)} disabled={submit.busy}
      confirm={()=>submit.run(async call=>{
        await call({action:"deleteSearch",id:remove.id,confirmed:true});ask(undefined);reload();return t("搜索服务已移除");
      })}>
      <p>{remove.config.name}</p><p>{t("所有引用这个接口的提问入口都将失去此来源。")}</p>
      <Status {...submit}/>
    </Confirm>}
  </>;
}

const empty:CustomSearchConfig={
  name:"",endpoint:"",method:"POST",headers:{},request_template:'{"query":"{{query}}","limit":"{{limit}}"}',
  results_path:"results",title_path:"title",url_path:"url",snippet_path:"content",date_path:""
};
const paths={results_path:"结果数组",title_path:"标题",url_path:"链接",snippet_path:"正文摘要",date_path:"发布日期"};
function Editor({initial,close,done}:{initial?:CustomSearchItem;close:()=>void;done:()=>void}){
  const [config,set]=useState(initial?.config||empty);
  const [headers,changeHeaders]=useState(JSON.stringify(config.headers,null,2));
  const [key,password]=useState(""),[clear,reset]=useState(false),[agree,consent]=useState(false);
  const submit=useSubmit();
  const changedEndpoint=initial?.has_api_key&&config.endpoint!==initial.config.endpoint;
  const dirty=!!key||clear||config!==(initial?.config||empty)||headers!==JSON.stringify(config.headers,null,2);
  useDraft(dirty);
  const update=(patch:Partial<CustomSearchConfig>)=>{set({...config,...patch});consent(false);};
  return <form className="mg-stack" autoComplete="off" onSubmit={e=>{
    e.preventDefault();
    if(!agree)return;
    void submit.run(async call=>{
      let parsed:unknown;
      try{parsed=JSON.parse(headers||"{}");}catch{throw Error(t("请把请求头写成 JSON 对象。"));}
      if(changedEndpoint&&!key&&!clear)throw Error(t("接口地址已变化，请重新输入或清除原有密钥。"));
      const input=customSearchWriteSchema.safeParse({config:{...config,headers:parsed},api_key:clear?null:key||undefined});
      if(!input.success)throw Error(t("请检查搜索服务参数。")+" "+input.error.issues[0].path.join("."));
      await call({action:initial?"updateSearch":"createSearch",id:initial?.id,confirmed:true,body:input.data});
      password("");done();
    });
  }}>
    <div className="mg-grid">
      <label>{t("名称")}<input required maxLength={80} value={config.name} onChange={e=>update({name:e.target.value})}/></label>
      <label>{t("请求方法")}<select value={config.method} onChange={e=>update({method:e.target.value as CustomSearchConfig["method"]})}>
        <option>GET</option><option>POST</option>
      </select></label>
    </div>
    <label>{t("搜索接口地址")}<input required type="url" placeholder="https://" value={config.endpoint} onChange={e=>update({endpoint:e.target.value})}/></label>
    <label>{t("API 密钥")}<input type="password" autoComplete="new-password" maxLength={4096} value={key} disabled={clear}
      placeholder={initial?.has_api_key?t("留空保留已有密钥"):t("选填")} onChange={e=>password(e.target.value)}/></label>
    {initial?.has_api_key&&<label className="mg-check"><input type="checkbox" checked={clear} onChange={e=>{reset(e.target.checked);password("");}}/>{t("清除已有密钥")}</label>}
    <p className="mg-note">{t("在请求头和参数里用 {{api_key}} 引用密钥。不要直接粘贴密钥，这些字段会再次显示。")}</p>
    <label>{t("请求头")}<textarea className="mg-mono" value={headers} onChange={e=>{changeHeaders(e.target.value);consent(false);}}/></label>
    <label>{t("请求参数，需包含 {{query}}")}<textarea className="mg-mono" required value={config.request_template} onChange={e=>update({request_template:e.target.value})}/></label>
    <div className="mg-grid">{(Object.keys(paths)as (keyof typeof paths)[]).map(path=><label key={path}>
      {t(paths[path])}<input value={config[path]} onChange={e=>update({[path]:e.target.value})}/></label>)}</div>
    <label className="mg-check"><input type="checkbox" checked={agree} onChange={e=>consent(e.target.checked)}/>{t("我信任这个接口，同意将配置保存到账号，并在启用后向它发送检索词。")}</label>
    <Status {...submit}/>
    <div className="mg-row mg-end">
      <button type="button" onClick={()=>{if(!dirty||confirm(t("放弃未保存的修改？")))close();}} disabled={submit.busy}>{t("取消")}</button>
      <button className="mg-primary" disabled={submit.busy||!agree}>{t("保存")}</button>
    </div>
  </form>;
}
