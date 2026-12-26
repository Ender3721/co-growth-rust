import { useMemo, useState } from "react";
import { defaultSpeakerSides, parseSpeakerTranscript, type SpeakerFields, type SpeakerSide } from "./conversationSpeakers";
import { t, useUiLanguage } from "./i18n";

export function useSpeakerImport(input: string) {
  const language = useUiLanguage();
  const [options, setOptions] = useState<SpeakerFields>({});
  const [overrides, setOverrides] = useState(new Map<string, SpeakerSide>());
  const parsed = useMemo(() => parseSpeakerTranscript(input, options), [input, options, language]);
  const sides = useMemo(() => {
    const result = defaultSpeakerSides([...new Set(parsed.messages.map(message => message.speaker))]);
    for (const [name, side] of overrides) if (result.has(name)) result.set(name, side);
    return result;
  }, [parsed, overrides]);
  return { parsed, sides, options, setOptions, setSide(name: string, side: SpeakerSide) {
    setOverrides(previous => new Map(previous).set(name, side));
  } };
}

export function SpeakerImportFields({ state, disabled }: { state: ReturnType<typeof useSpeakerImport>; disabled: boolean }) {
  const { parsed, sides, options, setOptions, setSide } = state;
  return <div className="speaker-import-fields">
    {parsed.fields ? <div className="speaker-import-controls">
      {(["speaker", "content"] as const).map(field => <label key={field}>{t(field === "speaker" ? "发言人字段" : "正文字段")}
        <select disabled={disabled} value={parsed.fields![field]} onChange={event => setOptions({ ...options, [field]: event.target.value })}>
          <option value="" disabled>{t("选择字段")}</option>
          {parsed.fields!.keys.map(key => <option key={key}>{key}</option>)}
        </select>
      </label>)}
    </div> : <label>{t("发言人名称（可选）")}
      <input value={options.names ?? ""} onChange={event => setOptions({ ...options, names: event.target.value })}
        disabled={disabled} placeholder={t("自动识别，也可用逗号指定姓名")}/>
    </label>}
    {sides.size > 0 && <fieldset><legend>{t("发言位置")}</legend><div className="speaker-import-controls">
      {Array.from(sides, ([name, side]) => <label key={name}><span>{name}</span>
        <select aria-label={t("{0}的发言位置", name)} value={side} disabled={disabled} onChange={event => setSide(name, event.target.value as SpeakerSide)}>
          <option value="right">{t("右侧")}</option><option value="left">{t("左侧")}</option>
        </select>
      </label>)}
    </div></fieldset>}
  </div>;
}
