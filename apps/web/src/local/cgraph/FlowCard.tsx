import {ArrowDownLeft,ArrowUpRight,Check,Hourglass,RotateCcw} from "lucide-react";
import {t} from "../../i18n";
import type {CardFrame} from "./timeline";
import {opName,portName} from "./flowLabels";

export type PickOrder=(id:string,op:"highest"|"lowest")=>void;
export function FlowCard({card,id,choose,saving,previous}:{card:CardFrame;id:string;choose:PickOrder;saving:boolean;previous?:boolean}){
  const {op,active,waiting,values,excluded,incoming}=card;
  const sink=op==="collect";
  const status=active?"sending":incoming?"receiving":waiting?.length?"waiting":values?"ready":"idle";
  const state=previous?t("上次结果"):waiting?.length?t("还在等待"):opName(op);
  const preview=card.pairs??(waiting?.length?waiting:values);
  const short=preview?.slice(sink?-4:0,sink?undefined:4);
  return <div className="cg-card-live" data-run-node={previous?undefined:id} data-previous-node={previous?id:undefined} data-stage={status} data-op={op}>
    <div className="cg-card-op">
      {status==="waiting"?<Hourglass/>:active?<ArrowUpRight/>:incoming?<ArrowDownLeft/>:values?<Check/>:null}
      {!previous&&(op==="highest"||op==="lowest")?
        <select className="nodrag nopan nokey" value={op} disabled={saving}
          aria-label={t("节点 {0} 的操作",id)} onChange={e=>choose(id,e.target.value as "highest"|"lowest")}
          onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}
          onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
          <option value="highest">{opName("highest")}</option><option value="lowest">{opName("lowest")}</option>
        </select>:<span>{state}</span>}
      {sink&&<b>{t("{0} 项",values?.length??0)}</b>}
    </div>
    {!!excluded?.length&&<div className="cg-card-back"><RotateCcw/>{t("已排除")} {excluded.slice(-5).join("、")}</div>}
    <div className="cg-card-values">
      {incoming&&!card.pairs&&!sink?incoming.slice(0,4).map((v,i)=><span key={i} data-channel={v.port}>
        <small>{portName(v.port)}</small>{v.text}
      </span>):short?.length?<>{short.map((v,i)=><span key={i} data-latest={!!card.pairs&&i===short.length-1}>{v}</span>)}{preview!.length>4&&<small>+{preview!.length-4}</small>}</>:
        <small>{!values?t("等待输入"):op==="when"?t("已触发，不再重复发送"):t("没有匹配项")}</small>}
    </div>
  </div>;
}
