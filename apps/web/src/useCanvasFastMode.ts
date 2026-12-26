import { useEffect, useRef, useState } from 'react';
import { api, session } from './api';
import type { FastModeRequest, FastSession } from '@co-growth/contracts/question-sources';

export function useCanvasFastMode(canvasId: string, allowed: boolean) {
  const scope = `${canvasId}:${session.token}`;
  const [selected, setSelected] = useState('');
  const [visited, setVisited] = useState('');
  const lease = useRef({ scope, id: crypto.randomUUID(), revision: Date.now() });
  if (lease.current.scope !== scope) lease.current = { scope, id: crypto.randomUUID(), revision: Date.now() };
  const enabled = selected === scope && allowed;
  const setEnabled = (value: boolean) => { setSelected(value ? scope : ''); if (value) setVisited(scope); };
  // Keep the session until canvas exit, including when the user switches back to normal.
  useEffect(() => {
    if (visited !== scope || !allowed) return;
    const token = session.token, current = lease.current;
    const send = (active: boolean) => {
      if (token !== session.token) return;
      const body: FastSession = { session_id: current.id, project_id: canvasId, revision: ++current.revision, active };
      void api('/canvases/fast-session', { method: 'POST', body: JSON.stringify(body), keepalive: !active }).catch(() => undefined);
    };
    send(true);
    const timer = setInterval(() => send(true), 30000);
    const leave = () => send(false), enter = () => send(true);
    window.addEventListener('pagehide', leave); window.addEventListener('pageshow', enter);
    return () => { clearInterval(timer); window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', enter); send(false); };
  }, [scope, visited, allowed, canvasId]);
  const request = (): FastModeRequest => enabled ? {
    fast_mode: true, project_id: canvasId, fast_session_id: lease.current.id, fast_revision: ++lease.current.revision
  } : { fast_mode: false };
  return { enabled, setEnabled, request };
}
