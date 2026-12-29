import {useLayoutEffect,useRef} from "react";
import {nativePlatform} from "../../nativeFiles";

type Action="new"|"newExtended"|"save"|"duplicate"|"export"|"close"|"closeWindow"|"next"|"previous"|"pending"|"canOpen";
export type MacCommand=(action:Action)=>Promise<boolean>;

declare global {
  interface Window {__coGrowthMacCommand?:MacCommand}
}

// Native menus may request existing editor actions. They never pass a path,
// file bytes, session data or JavaScript supplied by an opened document.
export function useMacCommands(ready:()=>boolean,command:MacCommand){
  const latest=useRef({ready,command});
  useLayoutEffect(()=>{latest.current={ready,command};});
  useLayoutEffect(()=>{
    if(nativePlatform!=="macOS")return;
    const dispatch:MacCommand=async action=>{
      // A new tab exposes its file name before its editor is ready. Closing
      // the last tab remounts the library and reloads its catalog.
      for(let i=0;i<40&&!latest.current.ready();i++)await new Promise(resolve=>window.setTimeout(resolve,50));
      if(window.__coGrowthMacCommand!==dispatch||!latest.current.ready())return false;
      return latest.current.command(action);
    };
    window.__coGrowthMacCommand=dispatch;
    return ()=>{if(window.__coGrowthMacCommand===dispatch)delete window.__coGrowthMacCommand;};
  },[]);
}

// Wait for the workbench's existing async write, including its conflict
// decision. If the workbench changed underneath us, keep the window open.
export async function closeMacLibrary(){
  const close=window.__coGrowthClose;
  if(!close)return true;
  while(window.__coGrowthClose===close){
    const result=close();
    if(result!=="wait")return result==="saved";
    await new Promise(resolve=>window.setTimeout(resolve,75));
  }
  return false;
}
