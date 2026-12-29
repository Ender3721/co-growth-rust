import {t} from "../i18n";
import type {ReactNode} from "react";
import {ArrowLeft,LayoutList,Network} from "lucide-react";
import {Brand} from "./Brand";

type Props={
  nodes:ReadonlyArray<{id:string;name:string}>;
  list:boolean;
  showList:(list:boolean)=>void;
  choose:(id?:string)=>void;
  chosen?:string;
  canDraw?:boolean;
  busy?:boolean;
  back?:()=>void;
  source?:string;
  children?:ReactNode;
};

export function ConstructionHeader({nodes,list,showList,choose,chosen,canDraw=true,busy,back,source,children}:Props){
  return <header className="run-header">
    <div className="run-brand-row">
      <h1><Brand size={34}/><span>CO-GROWTH</span><b>{t("构建空间")}</b></h1>
      {back&&<button type="button" className="run-return" onClick={back} disabled={busy}>
        <ArrowLeft/>{t("返回工作界面")}
      </button>}
      <span className="run-source">{source??t("仅限本机 · 所有空间共用")}</span>
    </div>
    <div className="run-toolbar">
      <div className="run-modes" role="group" aria-label={t("查看方式")}>
        <button disabled={!canDraw} aria-pressed={!list} onClick={()=>showList(false)}><Network/>{t("关系图")}</button>
        <button aria-pressed={list} onClick={()=>showList(true)}><LayoutList/>{t("模块列表")}</button>
      </div>
      {!list&&<select aria-label={t("定位模块")} className="run-locate" value={chosen??""} onChange={e=>choose(e.target.value||undefined)}>
        <option value="">{t("全部模块")}</option>
        {nodes.map(n=><option key={n.id} value={n.id}>{t(n.name)} · {n.id}</option>)}
      </select>}
      {children}
    </div>
  </header>;
}
