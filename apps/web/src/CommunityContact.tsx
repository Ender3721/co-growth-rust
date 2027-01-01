import { useId, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Mail, Users } from "lucide-react";
import { t, useUiLanguage } from "./i18n";
import "./communityContact.css";

export const COMMUNITY_GROUP_URL = "https://qm.qq.com/q/u62B0AEdQQ";
export const COMMUNITY_GROUP_NUMBER = "1056760038";
export const COMMUNITY_GROUP_NAME = "共进智能-公测群";
export const CONTACT_EMAIL = "contact@co-growth.cn";

export function CommunityContact({ variant = "default", heading }: { variant?: "default" | "promo"; heading?: string }) {
  useUiLanguage();
  const numberId = useId();
  const feedbackId = useId();
  const groupNumber = useRef<HTMLInputElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  async function copyNumber() {
    if (copyState === "copying") return;
    setCopyState("copying");
    try {
      await navigator.clipboard.writeText(COMMUNITY_GROUP_NUMBER);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
      groupNumber.current?.focus();
      groupNumber.current?.select();
    }
  }
  return <div className={`cg-community cg-community--${variant}`}>
    <div className="cg-community-copy">
      <h2>{heading || t("联系我们")}</h2>
      <p className="cg-community-name"><Users size={18} aria-hidden="true" />{COMMUNITY_GROUP_NAME}</p>
      <div className="cg-community-number"><label htmlFor={numberId}>{t("QQ 群号")}</label><input ref={groupNumber} id={numberId} readOnly value={COMMUNITY_GROUP_NUMBER} aria-describedby={copyState === "failed" ? feedbackId : undefined} onFocus={event => event.currentTarget.select()} /></div>
    </div>
    <div className="cg-community-actions">
      <a className="cg-community-action cg-community-join" href={COMMUNITY_GROUP_URL} target="_blank" rel="noopener noreferrer"><Users size={17} aria-hidden="true" />{t("加入公测群")}<ExternalLink size={14} aria-hidden="true" /></a>
      <button type="button" className="cg-community-action" disabled={copyState === "copying"} onClick={() => void copyNumber()}>{copyState === "copied" ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}{copyState === "copying" ? t("复制中…") : copyState === "copied" ? t("已复制群号") : t("复制群号")}</button>
      <a className="cg-community-action cg-community-mail" target="_blank" rel="noreferrer noopener" href={`mailto:${CONTACT_EMAIL}`} aria-label={t("发送邮件至 {0}", CONTACT_EMAIL)}><Mail size={17} aria-hidden="true" /><span>{CONTACT_EMAIL}</span></a>
    </div>
    <p className="cg-community-feedback" id={feedbackId} role="status" aria-live="polite">{copyState === "failed" ? t("未能自动复制，请长按或选择群号复制。") : copyState === "copied" ? t("群号已复制，可在 QQ 中搜索加入。") : ""}</p>
  </div>;
}
