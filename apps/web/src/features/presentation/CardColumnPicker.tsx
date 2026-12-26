import { Columns3 } from "lucide-react";
import { t } from "../../i18n";
import "./cardDisplayControls.css";

export const cardColumnOptions = ["auto", "1", "2", "3", "4", "5", "6"] as const;
export type CardColumns = typeof cardColumnOptions[number];

export function CardColumnPicker({ value, onChange }: { value: CardColumns; onChange: (columns: CardColumns) => void }) {
  return <label className="card-column-picker" title={t("显示列数")}>
    <Columns3 aria-hidden="true" size={15}/><span aria-hidden="true">{value === "auto" ? t("自动") : value}</span>
    <select aria-label={t("显示列数")} value={value} onChange={event => onChange(event.target.value as CardColumns)}>
      {cardColumnOptions.map(option => <option key={option} value={option}>{option === "auto" ? t("自动列数") : t("{0} 列", option)}</option>)}
    </select>
  </label>;
}
