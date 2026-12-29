import {Languages} from "lucide-react";
import {setUiLanguage,t,useUiLanguage,useUiLanguagePreference,type UiLanguagePreference} from "../i18n";

export function LanguageChoice(){
  const value=useUiLanguagePreference();
  const language=useUiLanguage();
  return <label className="lc-language">
    <Languages size={17} aria-hidden/>
    <select aria-label={t("界面语言")} value={value} onChange={event=>setUiLanguage(event.target.value as UiLanguagePreference)}>
      <option value="auto">{t("自动")} · {language==="en"?"English":"中文"}</option>
      <option value="zh-CN" lang="zh-CN">中文</option>
      <option value="en" lang="en">English</option>
    </select>
  </label>;
}
