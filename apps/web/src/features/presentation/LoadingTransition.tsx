import { t, useUiLanguage } from "../../i18n";
import { LoadingArtwork, type LoadingKind } from "./LoadingArtwork";

export function LoadingTransition({ kind = "switch", screen = false }: {
  kind?: LoadingKind;
  screen?: boolean;
}) {
  useUiLanguage();
  return (
    <div className={"cg-loading" + (screen ? " cg-loading-screen" : "")} data-loading-motion={kind} role="status">
      <LoadingArtwork kind={kind} />
      <span className="cg-loading-label">{t("加载中...")}</span>
    </div>
  );
}
