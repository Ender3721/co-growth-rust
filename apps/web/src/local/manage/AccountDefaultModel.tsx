import {useEffect,useRef} from "react";
import {preferenceEdit,preferenceFieldsSchema,settingsResponseSchema} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Status} from "./controls";
import {useManager,useRemote,useSubmit} from "./service";

type ModelList={models:{id:string;label:string}[]};
export function AccountDefaultModel(){
  const manager=useManager(),revision=useRef(manager.revision);
  const settings=useRemote<unknown>("preferences"),models=useRemote<ModelList>("models"),submit=useSubmit();
  const current=settingsResponseSchema.safeParse(settings.data).data?.preferred_model;
  const choices=models.data?.models||[];
  useEffect(()=>{
    if(revision.current===manager.revision)return;
    revision.current=manager.revision;
    settings.reload();models.reload();
  },[manager.revision,settings.reload,models.reload]);
  function change(id:string){
    if(!current||!choices.some(option=>option.id===id))return;
    void submit.run(async call=>{
      const body=preferenceEdit({preferred_model:current},{preferred_model:id});
      if(!body)return;
      const updated=preferenceFieldsSchema.parse(await call({action:"writePreferences",body}));
      if(updated.preferred_model!==id)throw Error(t("保存回执不匹配，请重新读取。"));
      manager.refresh();
      return t("已保存到账号");
    });
  }
  return <div className="lc-account-model">
    <label className="lc-preference"><strong>{t("账号默认模型")}</strong>
      <select value={current||""} disabled={submit.busy||models.busy||settings.busy||!!settings.error||!!models.error||!current}
        onChange={e=>change(e.currentTarget.value)}>
        {!choices.some(option=>option.id===current)&&<option value={current||""} disabled>
          {t(current?"原模型连接已不可用，请重新选择":"正在读取…")}
        </option>}
        {choices.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
    <p>{t("下次在知我问答中生效。单次选择只影响本次回答。")}</p>
    {settings.data!==undefined&&!current&&<p role="alert">{t("设置内容不完整，暂时不能保存。")}</p>}
    <Status {...models}/><Status {...settings}/><Status {...submit}/>
  </div>;
}
