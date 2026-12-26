import {useState} from "react";
import {readFile} from "./readFile";
import {failure} from "./repository";
export function Source({file,value,update}:{file:boolean;value:string;update:(v:string)=>void}){
  const [error,say]=useState("");
  const [reading,read]=useState(false);
  return <>
    <label className="lc-field">原始材料<textarea disabled={reading} rows={8} value={value} maxLength={1048576}
      onChange={e=>update(e.target.value)} placeholder="粘贴文章或对话"/></label>
    {file&&<label className="lc-field">从本机读取文本文件<input type="file" disabled={reading} accept=".txt,.md,.markdown" onChange={async e=>{
      const f=e.target.files?.[0];e.target.value="";
      if(!f)return;
      read(true);say("");
      try{update(await readFile(f));}catch(e){say(failure(e));}finally{read(false);}
    }}/></label>}
    {error&&<p role="alert">{error}</p>}
  </>;
}
