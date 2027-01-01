import {t} from "../../i18n";
import {RefreshCw} from "lucide-react";
export function Status({error,busy,reload,data}:{error:string;busy:boolean;reload?:()=>void;data?:unknown}){
  if(error)return <p className="lc-net-error" role="alert">{error} {reload&&<button type="button" className="lc-text" onClick={reload}><RefreshCw size={14}/>{t("重试")}</button>}</p>;
  if(!data&&busy&&reload)return <p className="lc-net-note" role="status">{t("正在读取…")}</p>;
  return null;
}
