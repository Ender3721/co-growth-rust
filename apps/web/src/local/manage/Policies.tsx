import {useEffect,useState} from "react";
import {api} from "../../api";
import {t} from "../../i18n";
import {failure} from "../repository";

export type Policy={title:string;content:string;version:string;updated_at:string};
export type Catalog={operator:string;contact_email:string;storage_region:string;requires_cross_border_consent:boolean;
  documents:{privacy:Policy;terms:Policy}};
export function usePolicies(enabled=true){
  const [data,set]=useState<Catalog>(),[error,warn]=useState(""),[revision,retry]=useState(0);
  useEffect(()=>{
    const task=new AbortController();
    set(undefined);warn("");
    if(enabled)void api<Catalog>("/runtime/policies",{signal:task.signal,cache:"no-store"}).then(value=>{
      if(!value.documents?.terms?.version||!value.documents?.privacy?.version)throw Error(t("未能取得当前协议。"));
      if(!task.signal.aborted)set(value);
    }).catch(e=>{if(!task.signal.aborted)warn(failure(e));});
    return()=>task.abort();
  },[revision,enabled]);
  return {data,error,busy:enabled&&!data&&!error,reload:()=>retry(n=>n+1)};
}
export function Documents({catalog}:{catalog:Catalog}){
  return <div className="mg-policy">
    {[catalog.documents.terms,catalog.documents.privacy].map(doc=><details key={doc.version}>
      <summary>{doc.title} · {doc.updated_at}</summary>
      <article tabIndex={0}>{doc.content}</article>
    </details>)}
  </div>;
}
