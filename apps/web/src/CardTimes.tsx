import type { Card } from "./types";
import type { ReactNode } from "react";
import { cardTimestamp } from "./cardTime";
import { intlLocale, t, useUiLanguage } from "./i18n";
import "./cardTimes.css";

export function CardTimes({ card, children }: { card: Pick<Card, "collected_at" | "updated_at">; children?: ReactNode }) {
  useUiLanguage();
  return <div className="card-times">
    {(["collected_at", "updated_at"] as const).map(field => {
      const stamp = cardTimestamp(card[field]);
      const label = field === "collected_at" ? t("创建时间") : t("最近修改时间");
      const date = stamp === null ? null : new Date(stamp);
      return <span key={field}><span>{field === "collected_at" ? t("创建") : t("修改")}</span>{date
        ? <time aria-label={label} dateTime={date.toISOString()} title={`${label} · ${date.toLocaleString(intlLocale())}`}>{date.toLocaleString(intlLocale(), { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</time>
        : <span aria-label={label} title={t("暂无时间记录")}>—</span>}</span>;
    })}
    {children}
  </div>;
}
