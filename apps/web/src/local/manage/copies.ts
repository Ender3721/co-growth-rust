import {useRef} from "react";
import {t} from "../../i18n";
import type {Send} from "./service";

// Keep the request identity across a failed round trip. Never reuse an
// acknowledged request or one that targets a different team or card.
export function useStableCopy(){
  const pending=useRef(new Map<string,string>());
  return async(call:Send,action:"teamCopy"|"personalCopy",team:string,card:string)=>{
    const key=action+":"+team+":"+card;
    const request=pending.current.get(key)||crypto.randomUUID();
    pending.current.set(key,request);
    const result=await call<{cards:{source_id:string;card_id:string}[];count:number}>({
      action,confirmed:true,body:{team_id:team,request_id:request,card_ids:[card]}
    });
    if(result.count!==1||result.cards[0].source_id!==card||!result.cards[0].card_id)throw Error(t("复制未完成，请重试。"));
    pending.current.delete(key);
    return result.cards[0].card_id;
  };
}
