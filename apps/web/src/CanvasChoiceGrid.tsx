import { useId, useState } from "react";
import { Search } from "lucide-react";
import { t } from "./i18n";
import "./canvasChoiceGrid.css";

type CanvasChoice = { id: string; title: string; detail?: string; disabled?: boolean };

export function CanvasChoiceGrid({ label, choices, value, onChange, disabled = false }: {
  label: string; choices: readonly CanvasChoice[]; value: string;
  onChange: (id: string) => void; disabled?: boolean;
}) {
  const group = useId();
  const [search, setSearch] = useState("");
  const searchable = choices.length > 8 || search.length > 0;
  const matches = (choice: CanvasChoice, query: string) =>
    [choice.title || t("未命名画布"), choice.detail].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const visible = searchable && search.trim() ? choices.filter(choice => matches(choice, search)) : choices;

  function filter(query: string) {
    setSearch(query);
    const selected = choices.find(choice => choice.id === value);
    if (selected && !matches(selected, query)) onChange("");
  }

  return <div className="canvas-choice-picker">
    {searchable && <div className="canvas-choice-search">
      <Search size={16} aria-hidden="true"/>
      <input type="search" aria-label={t("搜索画布")} placeholder={t("搜索画布")} value={search} disabled={disabled}
        onChange={event => filter(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault(); }}/>
    </div>}
    <div className="canvas-choice-grid" role="radiogroup" aria-label={label}>
      {visible.map(choice => <label key={choice.id} className="canvas-choice">
        <input type="radio" name={group} value={choice.id} checked={choice.id === value}
          disabled={disabled || choice.disabled} onChange={() => onChange(choice.id)}/>
        <span><strong>{choice.title || t("未命名画布")}</strong>{choice.detail && <small>{choice.detail}</small>}</span>
      </label>)}
    </div>
    {choices.length > 0 && !visible.length && <p className="canvas-choice-empty" role="status">{t("没有匹配的画布")}</p>}
  </div>;
}
