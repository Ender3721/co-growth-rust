import {spawn} from "node:child_process";
import {once} from "node:events";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

export const root=fileURLToPath(new URL("../../../",import.meta.url));
const binary=join(root,"target","debug","co-growth-local"+(process.platform==="win32"?".exe":""));

export async function start(data){
  const child=spawn(binary,[],{cwd:data,windowsHide:true,stdio:["ignore","pipe","inherit"],
    env:{...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_DATA:data,CO_GROWTH_NO_OPEN:"1"}});
  const timeout=setTimeout(()=>child.kill(),30000);
  try{
    let buffer="";
    for await(const part of child.stdout.iterator({destroyOnReturn:false})){
      buffer+=part.toString();
      const match=buffer.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/);
      if(match)return {child,url:match[0]};
    }
    throw Error("The local server did not start");
  }finally{clearTimeout(timeout);}
}
export async function stop(child){
  if(child?.exitCode===null&&child.signalCode===null){
    const end=once(child,"exit");
    child.kill();
    await end;
  }
}
