import {useEffect,useRef,useState} from "react";
import {nativePlatform} from "../../nativeFiles";
import {t} from "../../i18n";

export const macRoom=nativePlatform==="macOS";
type Request={action:"choose";space:string;view:string}|{action:"clear"};
type Handler={postMessage:(request:Request)=>Promise<"cancel"|"review"|"invalid"|"cleared">};
const picker=()=> (window as Window & {webkit?:{messageHandlers?:{cgRoom?:Handler}}}).webkit?.messageHandlers?.cgRoom;

// The folder and its contents never cross the web/native boundary. Clear a
// pending review when the editor, current canvas or approval sheet changes.
export function useMacRequest(open:boolean,space:string,view:string){
  const [review,setReview]=useState(false);
  const generation=useRef(0);
  const clear=()=>{
    generation.current++;
    setReview(false);
    void picker()?.postMessage({action:"clear"}).catch(()=>{});
  };
  useEffect(()=>{
    if(!macRoom||!open)return;
    return clear;
  },[open,space,view]);
  const choose=async(refresh:()=>Promise<void>)=>{
    const ticket=++generation.current;
    setReview(false);
    const reply=await picker()?.postMessage({action:"choose",space,view});
    if(ticket!==generation.current||reply==="cancel")return;
    if(reply!=="review")throw Error(t("未找到有效请求。请在插件中重新发起连接，选择它返回的请求目录。"));
    await refresh();
    if(ticket===generation.current)setReview(true);
  };
  return {review,choose,clear};
}
