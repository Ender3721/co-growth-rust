import { useEffect } from 'react';
import { post, session } from './api';
import { parseObjectReference } from './features/graph-structure';

/** Activity spans the entire signed-in app, across canvases and panels. */
export function useGlobalMemoryActivity(userId?: string) {
  useEffect(()=>{
    if(!userId)return;
    const token=session.token;
    let last=0, trailing: ReturnType<typeof setTimeout> | undefined;
    const send=()=>{if(token!==session.token)return;last=Date.now();void post('/collaboration/activity',{}).catch(()=>undefined);};
    const activity=()=>{
      if(token!==session.token)return;
      if(trailing)clearTimeout(trailing);
      if(Date.now()-last>=10000)send();
      else trailing=setTimeout(send,10000-(Date.now()-last));
    };
    const events=['pointerdown','keydown','wheel','pointermove'] as const;
    events.forEach(event=>window.addEventListener(event,activity,{passive:true}));
    activity();
    return ()=>{if(trailing)clearTimeout(trailing);events.forEach(event=>window.removeEventListener(event,activity));};
  },[userId]);
}

export function memoryLink(href?: string) {
  return href ? parseObjectReference(href, location.href) : null;
}
