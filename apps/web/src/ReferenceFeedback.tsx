import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { referenceFeedbackStateSchema, type ReferenceFeedback } from '@co-growth/contracts/question-sources';
import { api, session } from './api';
import { t } from './i18n';
import './referenceFeedback.css';

export function ReferenceFeedbackLink({id,children}:{id:string;children:ReactNode}) {
  const token=session.token;
  return token ? <Feedback key={`${token}:${id}`} id={id} token={token}>{children}</Feedback> : <>{children}</>;
}
function Feedback({id,token,children}:{id:string;token:string;children:ReactNode}) {
  const [rating,setRating]=useState<ReferenceFeedback['rating']|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[unavailable,setUnavailable]=useState(false);
  const loaded=useRef(false),pending=useRef(false),alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    const changed=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail.id===id && detail.token===token){loaded.current=true;setRating(detail.rating);}};
    window.addEventListener('cg-reference-feedback',changed);
    return ()=>{alive.current=false;window.removeEventListener('cg-reference-feedback',changed);};
  },[id,token]);
  const current=()=>alive.current && session.token===token;
  async function load() {
    if(loaded.current || pending.current || session.token!==token)return;
    pending.current=true;setBusy(true);
    try {const state=referenceFeedbackStateSchema.parse(await api(`/reference-feedback/${id}`));if(current()){setRating(state.rating);loaded.current=true;}}
    catch(error){if(current() && (error as {status?:number}).status===404)setUnavailable(true);}
    finally{pending.current=false;if(current())setBusy(false);}
  }
  async function save(value:ReferenceFeedback['rating']) {
    if(pending.current || unavailable || session.token!==token || rating===value)return;
    pending.current=true;setBusy(true);setMessage('');
    try {
      const body:ReferenceFeedback={rating:value};
      const state=referenceFeedbackStateSchema.parse(await api(`/reference-feedback/${id}`,{method:'PUT',body:JSON.stringify(body)}));
      if(current()){
        loaded.current=true;setRating(state.rating);setMessage(t('评价已保存'));
        window.dispatchEvent(new CustomEvent('cg-reference-feedback',{detail:{id,token,rating:state.rating}}));
      }
    }catch{if(current())setMessage(t('保存失败，请重试'));}
    finally{pending.current=false;if(current())setBusy(false);}
  }
  return <span className="reference-feedback" onMouseEnter={()=>void load()} onFocus={()=>void load()}>
    {children}
    {!unavailable && <span className="reference-feedback-actions" role="group" aria-label={t('评价这条索引')} onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
      {(['good','bad'] as const).map(value=><button key={value} type="button" title={t(value==='good'?'索引得好':'索引不好')} aria-label={t(value==='good'?'索引得好':'索引不好')}
        aria-pressed={rating===value} disabled={busy} onClick={event=>{event.preventDefault();event.stopPropagation();void save(value);}}>
        {value==='good'?<ThumbsUp size={14}/>:<ThumbsDown size={14}/>}
      </button>)}
    </span>}
    {message && <span className="reference-feedback-status" role="status">{message}</span>}
  </span>;
}
