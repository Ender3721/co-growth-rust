import {useEffect,useRef} from "react";

type Result="wait"|"saved"|"cancel";
declare global {
  interface Window {__coGrowthClose?:()=>Result}
}

// A native close request can arrive while the canvas is waiting to autosave.
// The window polls the same request until the write finishes. A failed write
// returns control to the editor with the original draft still open.
export function useDesktopClose(save:()=>Promise<boolean>){
  const latest=useRef(save);
  latest.current=save;
  useEffect(()=>{
    let result:Result|undefined;
    window.__coGrowthClose=()=>{
      if(!result){
        result="wait";
        void latest.current().then(ok=>{result=ok?"saved":"cancel";},()=>{result="cancel";});
      }
      const state=result;
      if(state!=="wait")result=undefined;
      return state;
    };
    return ()=>{delete window.__coGrowthClose;};
  },[]);
}
