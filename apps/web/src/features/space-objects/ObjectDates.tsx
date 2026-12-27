import type {SpaceObjectDetail} from "@co-growth/contracts/graph";
import {intlLocale,t,useUiLanguage} from "../../i18n";
import "./objects.css";

export function ObjectDates({object}:{object:Pick<SpaceObjectDetail,"createdAt"|"updatedAt">}) {
  useUiLanguage();
  const {createdAt,updatedAt}=object;
  if(!createdAt&&!updatedAt)return null;
  const format=new Intl.DateTimeFormat(intlLocale(),{year:"numeric",month:"short",day:"numeric",
    hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  function value(ms:number) {
    const date=new Date(ms);
    return <dd><time dateTime={date.toISOString()} title={date.toLocaleString(intlLocale(),{timeZoneName:"short"})}>
      {format.format(date)}
    </time></dd>;
  }
  return <dl className="space-object-dates">
    {createdAt&&<><dt>{t("创建时间")}</dt>{value(createdAt)}</>}
    {updatedAt&&<><dt>{t("最近修改时间")}</dt>{value(updatedAt)}</>}
  </dl>;
}
